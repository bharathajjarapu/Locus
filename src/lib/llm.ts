import type { ChatCompletionMessage, ChatCompletionTool, ChatCompletionToolCall } from "@wllama/wllama/esm/index.js";
import { atom } from "@/lib/atom";
import { engine } from "@/lib/engine";
import { trim, type Message } from "@/lib/store";
import { find, models, options, own, setOptions, setOwn, type Model } from "@/lib/models";

export type Turn = ChatCompletionMessage;
type Stats = { speed: number; tokens: number };
type State = {
  model: Model;
  think: boolean;
  busy: boolean;
  status: "idle" | "loading" | "ready" | "error";
  progress: number;
  error?: string;
};

let wllama: Awaited<ReturnType<typeof engine>>;
let creating: Promise<typeof wllama> | undefined;
// Shares one lazily created chat engine across loading and cache operations.
const instance = () => (creating ??= engine().then((value) => (wllama = value)).catch((error) => {
  creating = undefined;
  throw error;
}));
// The model selected in saved options
const active = () => find(options().model);
const store = atom<State>({ model: active(), think: options().think && active().think, busy: false, status: "idle", progress: 0 });
const { get, set: update } = store;
export const useModel = store.use;
// Lets the transcript subscribe to thinking without tracking download progress.
export const useThinking = () => store.select((state) => state.think);
let loading: Promise<void> | undefined;
let gpu = false;

// The OPFS folder holding the dropped model files
const folder = async (create = false) => (await navigator.storage.getDirectory()).getDirectoryHandle("own", { create });

// Reads the dropped model files back from OPFS
async function files() {
  const list: File[] = [];
  for await (const handle of (await folder()).values()) if (handle.kind === "file") list.push(await handle.getFile());
  return list;
}

const part = 16 << 20;

// Downloads files as parallel 16 MB ranges kept in OPFS, so a broken download resumes, then hands them to wllama's cache
async function grab(urls: string[]) {
  if ((await wllama.modelManager.getModels()).some((item) => item.url === urls[0])) return;
  const cache = wllama.modelManager.cacheManager;
  const parts = await (await navigator.storage.getDirectory()).getDirectoryHandle("parts", { create: true });
  const queue: (() => Promise<void>)[] = [];
  let done = 0;
  let total = 0;
  const files = await Promise.all(urls.map(async (url) => {
    const head = await fetch(url, { method: "HEAD" });
    const size = Number(head.headers.get("content-length"));
    if (!head.ok || !size) throw new Error(`Download failed (${head.status}). Try again.`);
    const name = await cache.getNameFromURL(url);
    const dir = await parts.getDirectoryHandle(name, { create: true });
    const count = Math.ceil(size / part);
    total += size;
    for (let index = 0; index < count; index++) {
      const start = index * part;
      const length = Math.min(part, size - start);
      const saved = await dir.getFileHandle(String(index)).then((handle) => handle.getFile()).catch(() => null);
      if (saved?.size === length) { done += length; continue; }
      queue.push(async () => {
        const response = await fetch(url, { headers: { Range: `bytes=${start}-${start + length - 1}` } });
        const bytes = await response.arrayBuffer();
        if (!response.ok || bytes.byteLength !== length) throw new Error(`Download failed (${response.status}). Retry to resume.`);
        const writable = await (await dir.getFileHandle(String(index), { create: true })).createWritable();
        await writable.write(bytes);
        await writable.close();
        done += length;
        update({ progress: done / total });
      });
    }
    return { url, name, dir, size, count };
  }));
  update({ progress: done / total });
  // Six lanes pull ranges at once; a failure empties the queue so the others stop
  const lane = async () => { for (let job; (job = queue.shift()); ) await job().catch((error) => { queue.length = 0; throw error; }); };
  await Promise.all(Array.from({ length: 6 }, lane));
  for (const { url, name, dir, size, count } of files) {
    const blobs = await Promise.all(Array.from({ length: count }, async (_, index) => (await dir.getFileHandle(String(index))).getFile()));
    await cache.write(name, new Blob(blobs).stream(), { originalURL: url, originalSize: size, etag: "", mmprojURL: urls[1] });
    await parts.removeEntry(name, { recursive: true });
  }
}

// Downloads the model once (cached in OPFS afterwards) and loads it on GPU or CPU
export function load() {
  loading ??= (async () => {
    const { id, repo, file, mmproj } = active();
    update({ model: active(), status: "loading", progress: 0, error: undefined });
    try {
      await instance();
      const { compute } = options();
      const adapter = compute === "cpu" ? null : await navigator.gpu?.requestAdapter().catch(() => null);
      // ponytail: auto picks GPU by vendor only, since small models run slower on most integrated GPUs; add a speed test if it misjudges
      gpu = !!adapter && (compute === "gpu" || ["nvidia", "apple"].includes(adapter.info?.vendor));
      const config = {
        n_ctx: options().n_ctx,
        // Chat requests are serialized; one slot avoids extra recurrent state and context splitting.
        n_parallel: 1,
        flash_attn: true,
        // wllama defaults to half the cores; all of them decode ~60% faster, but reading images hangs with more than two
        ...(!gpu && { n_gpu_layers: 0, n_threads: mmproj ? 2 : navigator.hardwareConcurrency }),
      };
      if (id === "own") {
        await wllama.loadModel(await files(), config);
        // What a dropped model can do is read from its chat template
        const template = wllama.getChatTemplate() ?? "";
        setOwn({ tools: template.includes("tools"), think: template.includes("enable_thinking") });
      } else {
        const urls = [file, mmproj].filter(Boolean).map((name) => `https://huggingface.co/${repo}/resolve/main/${name}`);
        await grab(urls);
        await wllama.loadModelFromUrl({ url: urls[0], mmprojUrl: urls[1] }, config);
      }
      update({ model: active(), status: "ready", progress: 1 });
    } catch (error) {
      loading = undefined;
      update({ status: "error", error: String(error) });
      throw error;
    }
  })();
  return loading;
}

// Loads without throwing; failures show up in the model state
export const preload = () => load().catch(() => {});

// Frees the engine after any load in progress finishes, so two loads never share it
async function unload() {
  await loading?.catch(() => {});
  await wllama?.exit();
  loading = undefined;
}

// Swaps to another model, applying its recommended sampling
export async function pick(id: string) {
  const next = find(id);
  setOptions({ ...options(), think: next.think, ...next.preset, model: next.id });
  await unload();
  update({ model: next, think: options().think, status: "idle", progress: 0, error: undefined });
  await preload();
}

// Copies dropped GGUF files into OPFS and switches to them; an mmproj file among them adds vision
export async function adopt(dropped: File[]) {
  const ggufs = dropped.filter((item) => item.name.toLowerCase().endsWith(".gguf"));
  const main = ggufs.find((item) => !/mmproj/i.test(item.name));
  if (!main) throw new Error("Drop a .gguf model file");
  await unload();
  update({ status: "loading", progress: 0 });
  try {
    await remove("own").catch(() => {});
    const target = await folder(true);
    for (const item of ggufs) await item.stream().pipeTo(await (await target.getFileHandle(item.name, { create: true })).createWritable());
  } catch (error) {
    update({ status: "error", error: String(error) });
    throw error;
  }
  const size = ggufs.reduce((sum, item) => sum + item.size, 0);
  setOwn({ name: main.name.replace(/\.gguf$/i, ""), size: `${Math.round(size / 1e6)} MB`, mmproj: ggufs.some((item) => item !== main && /mmproj/i.test(item.name)) ? "mmproj" : undefined, tools: false, think: false });
  await pick("own");
}

// Turns the model's thinking on or off
export function toggleThink() {
  const think = !get().think;
  const model = active();
  setOptions({ ...options(), ...(model.reasoning && (think ? model.reasoning : model.preset)), think });
  update({ think });
}

// Whether thinking is on for the selected model
export const thinks = () => get().think;

// Reads the current model without subscribing during render.
export const modelId = () => get().model.id;

// Whether the selected model can call tools
export const canCallTools = () => active().tools;

// Whether the selected model can look at pictures
export const canSee = () => !!active().mmproj;

// Names what the loaded model runs on
export const backend = () => (gpu ? "WebGPU" : `CPU · ${wllama.getNumThreads()} threads`);

// Lists the downloaded copies of the catalog models
const stored = async () => {
  await instance();
  const copies = await wllama.modelManager.getModels();
  return models.map((item) => ({ id: item.id, copy: copies.find((entry) => entry.url.includes(item.file)) }));
};

// Lists the ids of downloaded models, including a dropped one
export const cached = async () => (await stored()).filter((item) => item.copy).map((item) => item.id).concat(own() ? "own" : []);

// Deletes one model's downloaded weights
export async function remove(id: string) {
  if (id === "own") {
    await (await navigator.storage.getDirectory()).removeEntry("own", { recursive: true });
    return setOwn(null);
  }
  await (await stored()).find((item) => item.id === id)?.copy?.remove();
}

// Marks the model busy while a task runs, so it cannot be swapped underneath it
export async function exclusive<T>(task: () => Promise<T>) {
  update({ busy: true });
  try {
    return await task();
  } finally {
    update({ busy: false });
  }
}

// Measures a short reply with the loaded model without touching chat history.
export async function measure(signal: AbortSignal) {
  if (get().busy || get().status !== "ready") throw new Error("Load an idle model before running the check.");
  let stats: Stats | undefined;
  await exclusive(() => reply({
    turns: [{ role: "user", content: "Write the numbers from 1 to 64, separated by spaces." }],
    signal,
    limit: 64,
    onText: (_text, result) => { if (result) stats = result; },
  }));
  if (signal.aborted) throw new DOMException("Check cancelled", "AbortError");
  if (!stats || !Number.isFinite(stats.speed) || stats.speed <= 0 || stats.tokens <= 0) throw new Error("No token speed was measured. Try again.");
  return { ...stats, backend: backend(), model: get().model.name };
}

type Request = {
  turns: Turn[];
  signal: AbortSignal;
  onText: (text: string, stats?: Stats, thought?: string) => void;
  limit?: number;
  think?: boolean;
  tools?: ChatCompletionTool[];
};

// Streams one reply, calling onText with the full text so far, and returns any tool calls the model made
export async function reply({ turns, signal, onText, limit, think = false, tools }: Request) {
  await load();
  signal.throwIfAborted();
  let text = "";
  let thought = "";
  const calls: ChatCompletionToolCall[] = [];
  // Everything left after the app-only settings is passed to the model as sampling
  const { n_ctx, compute, model: id, think: saved, ...sampling } = options();
  await wllama.createChatCompletion({
    ...sampling,
    ...(limit && { max_tokens: limit }),
    messages: turns,
    ...(tools?.length && { tools }),
    ...(active().think && { chat_template_kwargs: { enable_thinking: think } }),
    stream: true,
    abortSignal: signal,
    onData: (chunk) => {
      const delta = chunk.choices[0]?.delta as ((typeof chunk.choices)[number]["delta"] & { reasoning_content?: string }) | undefined;
      text += delta?.content ?? "";
      thought += delta?.reasoning_content ?? "";
      // Tool calls arrive in pieces, keyed by index
      for (const piece of delta?.tool_calls ?? []) {
        const call = (calls[piece.index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        call.id ||= piece.id ?? "";
        call.function.name += piece.function?.name ?? "";
        call.function.arguments += piece.function?.arguments ?? "";
      }
      const timings = chunk.timings;
      onText(text, timings && { speed: timings.predicted_per_second, tokens: timings.predicted_n }, thought);
    },
  });
  return calls.filter(Boolean).map((call, index) => ({ ...call, id: call.id || `call_${index}` }));
}

// Asks the model for a two-word chat title from the first message
export async function nameChat(text: string, signal: AbortSignal) {
  let out = "";
  const system = "Name the user's message with exactly 2 words. Reply with the 2 words only.\nExample: How do I bake bread -> Baking Bread";
  await exclusive(() =>
    reply({
      turns: [
        { role: "system", content: system },
        { role: "user", content: text.slice(0, 300) },
      ],
      signal,
      onText: (full) => (out = full),
      limit: 8,
    }),
  );
  const words = out.split("\n")[0].match(/[\p{L}\p{N}']+/gu) ?? [];
  return words.slice(0, 2).join(" ");
}

// Folds old messages into a summary saved with the chat once the live window passes the budget, so each message is summarized once; returns the summary and the messages still sent in full
export async function compact(chat: string, history: Message[], budget: number, signal: AbortSignal) {
  const key = `chat_meta_${chat}`;
  const saved: { id: string; text: string } | null = JSON.parse(localStorage.getItem(key) ?? "null");
  const from = saved ? history.findIndex((message) => message.id === saved.id) + 1 : 0;
  const old = from ? saved!.text : "";
  const live = history.slice(from);
  const fit = trim(live, budget);
  if (fit.length === live.length) return { summary: old, live };
  // Shrink to half the budget, so the next summary comes after as much new chat
  const kept = trim(live, budget / 2);
  const dropped = live.slice(0, live.length - kept.length);
  if (!dropped.length) return { summary: old, live };
  const lines = dropped.map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${message.content.slice(0, 600)}`).join("\n").slice(-6000);
  let text = "";
  const system = "Summarize this conversation in under 150 words. Keep names, facts, decisions and open questions. Reply with the summary only.";
  await exclusive(() =>
    reply({
      turns: [
        { role: "system", content: system },
        { role: "user", content: `${old ? `Earlier summary:\n${old}\n\n` : ""}New messages:\n${lines}` },
      ],
      signal,
      onText: (full) => (text = full),
      limit: 250,
    }),
  );
  if (!text.trim()) return { summary: old, live };
  localStorage.setItem(key, JSON.stringify({ id: dropped[dropped.length - 1].id, text: text.trim() }));
  return { summary: text.trim(), live: kept };
}
