"use client";

import { useContext, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { FormError, SmallButton } from "@/components/ui";
import { MAX_MESSAGE, REACTIONS, splitMentions, type ChatMessage } from "@/lib/chat-model";
import { Initial, PeopleContext } from "./people";

/** Often enough that others keep seeing "typing", without sending every key. */
const TYPING_EVERY_MS = 2000;
const MAX_SUGGESTIONS = 5;

type Props = {
  messages: ChatMessage[] | null;
  failed: boolean;
  /** False for viewers, who can only read. */
  canWrite: boolean;
  you: string | null;
  /** Names of the people writing something now. */
  typing: string[];
  onTyping: () => void;
  onSend: (text: string) => Promise<string | null>;
  onReact: (messageId: string, emoji: string, on: boolean) => Promise<string | null>;
  onClose: () => void;
};

type ReactionsProps = {
  message: ChatMessage;
  canReact: boolean;
  onReact: (emoji: string, on: boolean) => void;
};

function Reactions({ message: { reactions }, canReact, onReact }: ReactionsProps) {
  const [choosing, setChoosing] = useState(false);
  const unused = REACTIONS.filter((emoji) => !reactions.some((reaction) => reaction.emoji === emoji));
  if (!reactions.length && !canReact) return null;
  return (
    <div className="mt-1 flex min-h-7 flex-wrap items-center gap-1">
      {reactions.map(({ emoji, names, isYours }) => (
        <button
          key={emoji}
          type="button"
          disabled={!canReact}
          aria-pressed={isYours}
          aria-label={`${emoji} from ${names.join(", ")}`}
          title={names.join(", ")}
          onClick={() => onReact(emoji, !isYours)}
          className={`pop-in flex h-7 items-center gap-1 rounded-[3px] border px-1.5 text-xs tabular-nums ${isYours ? "border-accent bg-accent/8 font-semibold text-accent" : "border-hairline bg-white enabled:hover:border-ink"}`}
        >
          <span className="text-sm">{emoji}</span>
          <span key={names.length} className="count-in">
            {names.length}
          </span>
        </button>
      ))}
      {canReact && choosing &&
        unused.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={`React with ${emoji}`}
            onClick={() => {
              setChoosing(false);
              onReact(emoji, true);
            }}
            className="pop-in grid size-7 place-items-center rounded-[3px] text-base transition-transform hover:scale-125"
          >
            {emoji}
          </button>
        ))}
      {canReact && unused.length > 0 && (
        <button
          type="button"
          aria-expanded={choosing}
          aria-label={choosing ? "Close reactions" : "Add a reaction"}
          onClick={() => setChoosing(!choosing)}
          className={`h-7 rounded-[3px] px-1.5 text-xs font-medium text-muted hover:text-ink focus-visible:opacity-100 ${choosing || reactions.length ? "" : "opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100"}`}
        >
          {choosing ? "Close" : "+ React"}
        </button>
      )}
    </div>
  );
}

function timeLabel(iso: string) {
  const date = new Date(iso);
  const isToday = date.toDateString() === new Date().toDateString();
  return date.toLocaleString("en-US", {
    ...(isToday ? {} : { month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

function typingLabel(names: string[]) {
  if (!names.length) return "";
  if (names.length > 2) return "Several people are typing…";
  return `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} typing…`;
}

export function ChatPanel({ messages, failed, canWrite, you, typing, onTyping, onSend, onReact, onClose }: Props) {
  const people = useContext(PeopleContext);
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [picked, setPicked] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const lastTyping = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const names = people.map((person) => person.name);

  const last = messages?.at(-1)?.id;
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [last]);

  // The start of an @name just before the caret.
  const query = /(?:^|\s)@([^@\n]*)$/.exec(text.slice(0, caret))?.[1];
  const suggestions =
    query === undefined
      ? []
      : people
          .filter(({ id, name }) => id !== you && name.toLowerCase().startsWith(query.toLowerCase()))
          .slice(0, MAX_SUGGESTIONS);
  const active = Math.min(picked, suggestions.length - 1);

  function mention(name: string) {
    const start = caret - (query?.length ?? 0);
    const next = `${text.slice(0, start)}${name} ${text.slice(caret)}`.slice(0, MAX_MESSAGE);
    setText(next);
    setCaret(start + name.length + 1);
    box.current?.focus();
  }

  async function submit() {
    const sent = text;
    if (pending || !sent.trim()) return;
    setPending(true);
    setError(null);
    const message = await onSend(sent.trim());
    setPending(false);
    if (message) return setError(message);
    // Keeps anything typed while it was being sent.
    setText((current) => (current.startsWith(sent) ? current.slice(sent.length) : current));
    setCaret(0);
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (suggestions.length) {
      const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (step) {
        event.preventDefault();
        return setPicked((active + step + suggestions.length) % suggestions.length);
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        return mention(suggestions[active].name);
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <section
      aria-label="Board chat"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="fixed inset-0 z-10 flex flex-col bg-paper sm:inset-auto sm:right-6 sm:bottom-6 sm:h-[min(36rem,calc(100dvh-9rem))] sm:w-96 sm:rounded-[3px] sm:border sm:border-ink"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-ink py-3 pr-2 pl-5">
        <h2 className="text-2xl font-bold tracking-[-0.04em]">Chat</h2>
        <SmallButton look="quiet" className="px-3" onClick={onClose}>
          Close
        </SmallButton>
      </div>
      <div ref={scroller} role="log" tabIndex={0} aria-label="Messages" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
        {!messages && !failed && <p className="text-sm text-muted">Loading…</p>}
        {failed && <p className="mb-3 text-sm font-medium text-danger">The chat may be out of date.</p>}
        {messages?.length === 0 && <p className="text-sm text-muted">No messages yet.</p>}
        <ul className="space-y-2">
          {messages?.map((message) => (
            <li key={message.id} className="group flex gap-3 text-sm">
              <Initial name={message.author} size="medium" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap gap-x-2">
                  <span className="font-medium [overflow-wrap:anywhere]">
                    {message.isYours ? "You" : message.author}
                  </span>
                  <time dateTime={message.createdAt} className="text-muted">
                    {timeLabel(message.createdAt)}
                  </time>
                </p>
                <p className="leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
                  {splitMentions(message.text, names).map((part, index) =>
                    part.name ? (
                      <strong key={index} className="font-semibold text-accent">
                        {part.text}
                      </strong>
                    ) : (
                      part.text
                    ),
                  )}
                </p>
                <Reactions
                  message={message}
                  canReact={canWrite}
                  onReact={async (emoji, on) => setError(await onReact(message.id, emoji, on))}
                />
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p role="status" className="h-6 shrink-0 truncate px-5 text-xs text-muted">
        {typingLabel(typing)}
      </p>
      {canWrite ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="relative shrink-0 border-t border-hairline p-3"
        >
          {suggestions.length > 0 && (
            <ul
              role="listbox"
              aria-label="People to mention"
              className="absolute inset-x-3 bottom-full rounded-[3px] border border-ink bg-white py-1"
            >
              {suggestions.map((person, index) => (
                <li
                  key={person.id}
                  role="option"
                  aria-selected={index === active}
                  // Keeps the text box focused.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => mention(person.name)}
                  className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-ink/6 ${index === active ? "bg-ink/6" : ""}`}
                >
                  <Initial name={person.name} size="small" />
                  <span className="truncate">{person.name}</span>
                </li>
              ))}
            </ul>
          )}
          <FormError message={error} />
          <div className="flex items-end gap-2">
            <textarea
              ref={box}
              autoFocus
              rows={1}
              aria-label="Message"
              placeholder="Message, or @name"
              maxLength={MAX_MESSAGE}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setCaret(event.target.selectionStart);
                setPicked(0);
                const now = Date.now();
                if (!event.target.value.trim() || now - lastTyping.current < TYPING_EVERY_MS) return;
                lastTyping.current = now;
                onTyping();
              }}
              onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
              onKeyDown={keyDown}
              className="field-sizing-content max-h-32 min-h-10 min-w-0 flex-1 resize-none rounded-[3px] border border-line bg-white px-3 py-2 text-base hover:border-ink sm:text-sm"
            />
            <SmallButton type="submit" disabled={pending}>
              Send
            </SmallButton>
          </div>
        </form>
      ) : (
        <p className="shrink-0 border-t border-hairline px-5 py-3 text-sm text-muted">
          You can read this chat but not write in it.
        </p>
      )}
    </section>
  );
}
