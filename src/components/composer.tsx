import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { AiBrain01Icon, ArrowUp02Icon, ArrowUpRight01Icon, Attachment01Icon, Clock01Icon, Mic01Icon, StopIcon } from "@hugeicons/core-free-icons";
import { Chip } from "@/components/chip";
import { Pick } from "@/components/pick";
import { Spinner } from "@/components/ui/spinner";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/group";
import type { Attachment } from "@/lib/attach";
import { preload, pick, toggleThink, useModel } from "@/lib/llm";
import { useMobile } from "@/lib/mobile";
import { models } from "@/lib/models";
import { skills } from "@/lib/prompt";
import { useSpeech } from "@/lib/speech";
import { cn } from "@/lib/utils";

type Props = {
  busy: boolean;
  tall?: boolean;
  files: Attachment[];
  onAttach: (files: File[]) => void;
  onDetach: (id: string) => void;
  onSend: (text: string) => void;
  onQueue: (text: string) => void;
  onStop: () => void;
};

export const choices = models.map((item) => ({ value: item.id, label: item.name }));
const prompts = ["Explain a concept simply", "Draft a follow-up email", "Compare two options"];

// Input box style shared with message editing
export const frame =
  "rounded-2xl border border-input bg-card has-disabled:bg-card has-disabled:opacity-100 dark:bg-card dark:has-disabled:bg-card";

export function Composer({ busy, tall, files, onAttach, onDetach, onSend, onQueue, onStop }: Props) {
  const [input, setInput] = useState("");
  const { model, think, status, progress, error, busy: running } = useModel();
  const mobile = useMobile("(pointer: coarse), (width < 48rem)");
  const speech = useSpeech((text) => setInput((value) => `${value} ${text}`.trim()));
  const failed = status === "error" && !speech.error;
  const problem = failed ? error : speech.error;
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  // Sending waits until every attached file is read
  const matches = /^\/\S*$/.test(input) ? skills().filter((skill) => skill.name && skill.name.startsWith(input.slice(1))) : [];
  const reading = files.some((file) => file.status === "reading" || file.status === "indexing");
  const ready = Boolean(input.trim()) && !speech.listening;

  // Submits the draft as an immediate or queued message.
  function submit(send: (text: string) => void) {
    if (!ready || reading) return;
    send(input);
    setInput("");
    if (!mobile) editor.current?.focus({ preventScroll: true });
  }

  // Fills the draft and leaves focus in the editor.
  function suggest(text: string) {
    setInput(text);
    editor.current?.focus();
  }

  return (
    <form className="w-full space-y-2" onSubmit={(event) => { event.preventDefault(); submit(onSend); }}>
      {speech.listening && <p role="status" className="text-sm text-muted-foreground">{speech.status || "Listening…"}</p>}
      {matches.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {matches.map((skill) => (
            <Button key={skill.name} type="button" variant="outline" size="xs" title={skill.text} onClick={() => suggest(`/${skill.name} `)}>
              /{skill.name}
            </Button>
          ))}
        </div>
      )}
      {problem && (
        <Alert variant={failed ? "destructive" : "default"}>
          <AlertDescription>{problem}</AlertDescription>
          <AlertAction>
            {failed ? (
              <Button type="button" size="xs" variant="outline" onClick={() => void preload()}>
                Retry
              </Button>
            ) : (
              <Button type="button" size="xs" variant="ghost" onClick={speech.dismiss}>
                Dismiss
              </Button>
            )}
          </AlertAction>
        </Alert>
      )}
      <InputGroup
        className={cn(frame, dragging && "ring-2 ring-ring")}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          onAttach(Array.from(event.dataTransfer.files));
        }}
      >
        {files.length > 0 && (
          <div className="order-first flex max-h-24 w-full flex-wrap gap-1.5 overflow-y-auto px-3 pt-3">
            {files.map((file) => (
              <Chip key={file.id} name={file.name} status={file.status} error={file.error} onRemove={() => onDetach(file.id)} />
            ))}
          </div>
        )}
        <InputGroupTextarea
          ref={editor}
          autoFocus={!mobile}
          aria-label="Message"
          name="message"
          value={input}
          placeholder={busy ? "Send a follow-up…" : "Message…"}
          enterKeyHint="send"
          rows={1}
          className={cn("max-h-[min(12rem,28dvh)] px-4 pt-4 pb-2 text-base leading-6", tall ? "min-h-24" : "min-h-14")}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (speech.listening) void speech.listen();
            else event.currentTarget.form?.requestSubmit();
          }}
        />
        <InputGroupAddon align="block-end" className="flex-wrap justify-between gap-1 px-2.5 pb-2.5">
          <div className="flex min-w-0 items-center gap-1">
            <InputGroupButton size="icon-sm" aria-label="Attach files" title="Attach files" onClick={() => picker.current?.click()}>
              <HugeiconsIcon icon={Attachment01Icon} />
            </InputGroupButton>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                onAttach(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
            <Pick compact label={`${model.name}, chat model`} items={choices} value={model.id} onChange={(id) => void pick(id)} disabled={busy || running || status === "loading"}>
              <span className="min-w-0 max-w-32 truncate" title={model.name}>{model.name}</span>
              {status === "loading" && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{Math.round(progress * 100)}%</span>}
            </Pick>
            {model.think && (
              <InputGroupButton variant={think ? "secondary" : "ghost"} size="icon-sm" aria-label="Thinking" title="Thinking" aria-pressed={think} disabled={busy || running} onClick={toggleThink}>
                <HugeiconsIcon icon={AiBrain01Icon} />
              </InputGroupButton>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {!busy && (
              <InputGroupButton
                variant={speech.listening ? "destructive" : "ghost"}
                size="icon-sm"
                aria-label={speech.listening ? "Stop dictation" : "Dictate"}
                aria-pressed={speech.listening}
                title={speech.status || (speech.listening ? "Stop dictation" : "Dictate in English")}
                onClick={speech.listen}
              >
                {speech.status ? <Spinner /> : <HugeiconsIcon icon={speech.listening ? StopIcon : Mic01Icon} />}
              </InputGroupButton>
            )}
            {busy && ready && (
              <InputGroupButton size="icon-sm" aria-label="Queue message" title="Send after the current reply" disabled={reading} onClick={() => submit(onQueue)}>
                <HugeiconsIcon icon={Clock01Icon} />
              </InputGroupButton>
            )}
            {busy && (
              <InputGroupButton variant="secondary" size="icon-sm" aria-label="Stop" title="Stop reply" onClick={onStop}>
                <HugeiconsIcon icon={StopIcon} />
              </InputGroupButton>
            )}
            {(!busy || ready) && (
              <InputGroupButton type="submit" variant="default" size="icon-sm" aria-label={busy ? "Steer" : "Send"} title={busy ? "Interrupt with this message" : "Send message"} disabled={!ready || reading}>
                <HugeiconsIcon icon={ArrowUp02Icon} />
              </InputGroupButton>
            )}
          </div>
        </InputGroupAddon>
      </InputGroup>
      {tall && (
        <div className="flex flex-wrap gap-2 pt-2">
          {prompts.map((prompt) => (
            <Button key={prompt} type="button" variant="outline" size="sm" className="h-auto min-h-8 rounded-full py-1.5 text-left font-normal whitespace-normal text-muted-foreground" onClick={() => suggest(prompt)}>
              {prompt}
              <HugeiconsIcon icon={ArrowUpRight01Icon} aria-hidden="true" />
            </Button>
          ))}
        </div>
      )}
    </form>
  );
}
