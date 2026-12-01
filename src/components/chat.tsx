import { lazy, startTransition, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Artifact } from "@/components/artifact";
import { Composer } from "@/components/composer";
import { Header } from "@/components/header";
import { Permit } from "@/components/permit";
import { Question } from "@/components/question";
import { Turn } from "@/components/turn";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { run } from "@/lib/agent";
import { useAttachments } from "@/lib/attach";
import { compact, modelId, nameChat, pick, thinks, useThinking, type Turn as Prompt } from "@/lib/llm";
import { options } from "@/lib/models";
import { recall } from "@/lib/memory";
import { system, withFiles } from "@/lib/prompt";
import { getMessages, greet, markdown, saveMessages, title, trim, uid, type Chat as ChatTab, type Message as Entry, type Source as Citation } from "@/lib/store";
import { useMobile } from "@/lib/mobile";
import { cn, download } from "@/lib/utils";

type Props = {
  chat: ChatTab;
  name: string;
  nerd: boolean;
  onTitle: (name: string) => void;
  onFork: (messages: Entry[]) => void;
  onNew: () => void;
};

const Source = lazy(() => import("@/components/source"));

export function Chat({ chat, name, nerd, onTitle, onFork, onNew }: Props) {
  const [messages, setMessages] = useState(() => getMessages(chat.id));
  // shortcut: older batches stay mounted; window both ends if fully expanded chats become costly.
  const [start, setStart] = useState(() => Math.max(0, messages.length - 40));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [incognito, setIncognito] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const naming = useRef<Promise<void> | null>(null);
  const next = useRef("");
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const position = useRef(0);
  const anchor = useRef<{ node: Element; top: number } | null>(null);
  const think = useThinking();
  const attachments = useAttachments();
  const [source, setSource] = useState<Citation | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const overlay = useMobile("(width < 64rem)");
  const empty = messages.length === 0;

  // Opens a passage while remembering where keyboard focus should return.
  const open = useCallback((source: Citation) => {
    opener.current = document.activeElement as HTMLElement;
    startTransition(() => setSource({ ...source }));
  }, []);

  // Closes the viewer and restores focus to the citation.
  function close() { setSource(null); requestAnimationFrame(() => opener.current?.focus()); }

  useEffect(() => () => abort.current?.abort(), []);

  // Sends the queued message once the current reply ends.
  const sendQueued = useEffectEvent(() => {
    const text = next.current;
    if (text) {
      next.current = "";
      void send(text);
    }
  });
  useEffect(() => {
    if (!busy) sendQueued();
  }, [busy]);

  // Holds a message until the current reply ends
  function queue(text: string) {
    next.current = `${next.current} ${text}`.trim();
  }

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (anchor.current) {
      // Holds the passage in place as off-screen height estimates settle.
      const restore = () => {
        const saved = anchor.current;
        if (saved) element.scrollTop += saved.node.getBoundingClientRect().top - saved.top;
      };
      restore();
      let frame = requestAnimationFrame(() => {
        restore();
        frame = requestAnimationFrame(() => { restore(); anchor.current = null; });
      });
      return () => cancelAnimationFrame(frame);
    } else if (stick.current) element.scrollTop = element.scrollHeight;
  }, [messages, start]);

  useEffect(() => {
    const element = scroller.current;
    if (empty || !element?.firstElementChild) return;
    const observer = new ResizeObserver(() => {
      if (stick.current && !anchor.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [empty]);

  // Prepends a small history batch without moving the passage being read.
  function earlier() {
    if (!start || anchor.current) return;
    const node = scroller.current?.querySelector('[data-slot="message"]');
    if (node) anchor.current = { node, top: node.getBoundingClientRect().top };
    stick.current = false;
    setStart((start) => Math.max(0, start - 20));
  }

  // Sends a message, replacing history from `cut` onward, and streams the reply; while busy, stops the reply and sends it next
  async function send(text: string, cut = messages.length, id?: string) {
    if (!text.trim()) return;
    if (busy) {
      queue(text);
      return abort.current?.abort();
    }
    // Edits keep the files the original message had
    const isNew = cut === messages.length;
    const files = isNew ? attachments.ready() : messages[cut]?.files;
    const images = isNew ? attachments.images() : [];
    const history: Entry[] = [...messages.slice(0, cut), { id: uid(), role: "user", content: text, ...(files?.length && { files }) }];
    const sources = files?.flatMap((file) => file.sources ?? []) ?? [];
    const answer: Entry = { id: uid(), role: "assistant", content: "", ...(sources.length && { sources }) };
    let latest = answer;
    let frame = 0;
    const flush = () => {
      frame = 0;
      setMessages([...history, latest]);
    };

    anchor.current = null;
    setMessages([...history, answer]);
    if (cut < messages.length) setStart(Math.max(0, Math.min(start, cut - 40)));
    setProblem("");
    attachments.clear();
    setBusy(true);
    stick.current = true;
    position.current = 0;
    if (cut === 0 && chat.name === "Chat" && !incognito) onTitle(title(text, 2));

    abort.current?.abort();
    const pending = naming.current;
    const controller = new AbortController();
    abort.current = controller;
    try {
      if (pending) await pending;
      controller.signal.throwIfAborted();
      if (id && id !== modelId()) {
        await pick(id);
        controller.signal.throwIfAborted();
      }
      const full = history.map((message) => ({ ...message, content: withFiles(message) }));
      const budget = options().n_ctx * 2;
      // Incognito chats are not saved, so they only trim
      const [{ summary, live }, facts, pictures] = await Promise.all([
        incognito ? { summary: "", live: trim(full, budget) } : compact(chat.id, full, budget, controller.signal),
        recall(text).catch(() => []),
        Promise.all(images.map(async (image) => ({ type: "image" as const, data: await image.arrayBuffer() }))),
      ]);
      controller.signal.throwIfAborted();
      const turns: Prompt[] = live.map(({ role, content }) => ({ role, content }));
      // Pictures go with the newest message only, since they are not saved
      if (pictures.length)
        turns[turns.length - 1] = {
          role: "user",
          content: [
            ...pictures,
            { type: "text", text: turns[turns.length - 1].content as string },
          ],
        };
      const update = (patch: Partial<Entry>) => {
        latest = { ...latest, ...patch };
        frame ||= requestAnimationFrame(flush);
      };
      await run({
        turns: [{ role: "system", content: system(name, facts.map((fact) => fact.text)) + (summary ? `\nSummary of the earlier conversation:\n${summary}` : "") }, ...turns],
        signal: controller.signal,
        think: thinks(),
        incognito,
        onText: (content, stats, thought) => update({ content, thought, ...stats }),
        onTools: (tools) => update({ tools, sources: [...new Map([...sources, ...tools.flatMap((tool) => tool.sources ?? [])].map((source) => [source.id, source])).values()] }),
      });
    } catch (error) {
      if ((error as Error).name !== "AbortError") {
        latest = { ...latest, content: `Something went wrong: ${(error as Error).message}` };
      }
    } finally {
      cancelAnimationFrame(frame);
      const final = latest.content || latest.thought || latest.tools ? [...history, latest] : history;
      setMessages(final);
      setBusy(false);
      if (!incognito) {
        try {
          saveMessages(chat.id, final);
        } catch {
          setProblem("This reply could not be saved on this device. Export the chat to keep a copy.");
        }
      }
      if (cut === 0 && chat.name === "Chat" && !incognito && latest.content && !controller.signal.aborted) {
        naming.current = nameChat(text, controller.signal).then((label) => {
          if (label && !controller.signal.aborted) onTitle(label);
        }).catch(() => {}).finally(() => { naming.current = null; });
      }
    }
  }

  // Regenerates an answer, first switching to another model when one is given
  function retry(index: number, id?: string) {
    void send(messages[index - 1].content, index - 1, id);
  }

  // Downloads this chat as Markdown or a standalone HTML page
  async function share(format: string) {
    const text = markdown(chat.name, messages);
    if (format === "md") return download(`${chat.name}.md`, text, "text/markdown");
    const { escape, render, stylesheet } = await import("@/components/markdown");
    const style = "body{max-width:48rem;margin:2rem auto;padding:0 1rem;font:16px/1.6 system-ui,sans-serif;color-scheme:light dark}pre{overflow:auto;padding:1rem;border-radius:.5rem;background:#8882}";
    download(`${chat.name}.html`, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(chat.name)}</title><link rel="stylesheet" href="${stylesheet}"><style>${style}</style>${render(text).replace(/<button[^>]*data-preview[^>]*>Preview<\/button>/g, "")}`, "text/html");
  }

  // Stable row callbacks use the latest history and attachments after each commit.
  const current = useRef({ send, retry, onFork, messages });
  useLayoutEffect(() => { current.current = { send, retry, onFork, messages }; });
  const edit = useCallback((text: string, index: number) => void current.current.send(text, index), []);
  const fork = useCallback((index: number) => current.current.onFork(current.current.messages.slice(0, index + 1)), []);
  const redo = useCallback((index: number, id?: string) => void current.current.retry(index, id), []);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <div inert={!!source && overlay} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Artifact />
        <Header title={empty ? "New chat" : chat.name} incognito={incognito} setIncognito={setIncognito} empty={empty} onNew={onNew} onShare={(format) => void share(format)} />

        <section aria-label="Conversation" className={cn("flex min-h-0 flex-1 flex-col", empty && "overflow-y-auto overscroll-contain")}>
          <div
            ref={scroller}
            data-slot="transcript"
            className={cn(
              "min-w-0 px-4 sm:px-7",
              empty
                ? "flex flex-1 basis-auto flex-col justify-end pt-12 pb-5 sm:pb-7"
                : "min-h-0 flex-1 overflow-y-auto overscroll-contain py-6 [overflow-anchor:none] sm:py-9",
            )}
            onScroll={(event) => {
              const element = event.currentTarget;
              // Content growing below the viewport is not an upward scroll.
              stick.current = element.scrollHeight - element.scrollTop - element.clientHeight < 96 || (stick.current && element.scrollTop >= position.current);
              position.current = element.scrollTop;
              element.style.overflowAnchor = stick.current ? "none" : "auto";
              if (element.scrollTop < 1000) earlier();
            }}
          >
            {empty ? (
              <div className="mx-auto w-full max-w-(--chat)">
                <h1 className="text-3xl leading-tight font-semibold tracking-[-0.035em] text-balance wrap-anywhere sm:text-5xl">
                  {incognito ? "Incognito chat" : greet(name)}
                </h1>
                <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                  {incognito ? "This conversation won't appear in your history." : "Chat with a model running on your device."}
                </p>
              </div>
            ) : (
              <div className="mx-auto flex max-w-(--chat) flex-col gap-7 sm:gap-9">
                {start > 0 && <Button variant="ghost" className="self-center text-muted-foreground" onClick={earlier}>Load earlier messages</Button>}
                {messages.slice(start).map((message, offset) => {
                  const index = start + offset;
                  return (
                    <Turn
                      key={message.id}
                      message={message}
                      index={index}
                      last={index === messages.length - 1}
                      busy={busy}
                      nerd={nerd}
                      think={think}
                      onSource={open}
                      onEdit={edit}
                      onFork={fork}
                      onRetry={redo}
                    />
                  );
                })}
              </div>
            )}
          </div>

          <div className={cn(
            "shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-7",
            !empty && "max-h-[65dvh] overflow-y-auto overscroll-contain border-t border-border/65 pt-3",
          )}>
            <div className="mx-auto max-w-(--chat)">
              {!empty && <><Permit /><Question /></>}
              {problem && <Alert variant="destructive" role="alert" className="mb-2"><AlertDescription>{problem}</AlertDescription></Alert>}
              <p role="status" className="sr-only">{busy ? "Generating a reply." : empty ? "" : "Chat ready."}</p>
              <Composer
                busy={busy}
                tall={empty}
                files={attachments.files}
                onAttach={(files) => void attachments.attach(files)}
                onDetach={attachments.detach}
                onSend={(text) => void send(text)}
                onQueue={queue}
                onStop={() => {
                  next.current = "";
                  abort.current?.abort();
                }}
              />
            </div>
          </div>
          {empty && <div aria-hidden="true" className="min-h-4 flex-[1.25]" />}
        </section>
      </div>
      <Suspense fallback={<p role="status" className="absolute inset-0 z-30 bg-background p-4 lg:static lg:w-[45%]">Loading document…</p>}>
        {source && <Source source={source} onClose={close} />}
      </Suspense>
    </div>
  );
}
