"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { FormError, SmallButton } from "@/components/ui";
import { COLOR_CLASS } from "@/lib/board-model";
import { call } from "@/lib/call-action";
import { countLabel, describeNotice, type Notice } from "@/lib/notification-model";
import { acceptInvite, declineInvite } from "../boards/actions";
import { Initial } from "../boards/[id]/people";
import { useNotices } from "./use-notices";
import { useTitleCount } from "./use-title-count";

/** The board on screen, where a card can open without going anywhere. */
type Here = { boardId: string; openCard: (cardId: string) => void; openChat: () => void };
type Answer = { text: string; boardId?: string };

type Props = {
  unread: number;
  openCardId?: string | null;
  here?: Here;
  /** For pages that show boards and invitations themselves. */
  refreshPage?: boolean;
};

export function Bell({ unread: initialUnread, openCardId = null, here, refreshPage }: Props) {
  const router = useRouter();
  const { unread, notices, failed, announcement, load, read } = useNotices({
    initialUnread,
    openCardId,
    onChange: refreshPage ? () => router.refresh() : undefined,
  });
  useTitleCount(unread);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ top: 0, right: 0 });
  const [answer, setAnswer] = useState<Answer | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const sheetId = useId();
  const headingId = useId();

  // Next.js keeps pages mounted after you leave them, so close it here too.
  useLayoutEffect(() => {
    const element = sheet.current;
    return () => element?.hidePopover();
  }, []);

  const close = () => sheet.current?.hidePopover();
  const canClear = notices?.some((notice) => notice.unread && notice.type !== "invite");

  function follow(event: MouseEvent, notice: Notice) {
    read(notice.card ? { cardId: notice.card.id } : { noticeId: notice.id });
    // Opening it in a new tab leaves this page as it is.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    close();
    if (here?.boardId !== notice.board.id) return;
    event.preventDefault();
    if (notice.card) here.openCard(notice.card.id);
    if (notice.type === "mention") here.openChat();
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={sheetId}
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${countLabel(unread)} unread` : "Notifications"}
        className="relative grid size-10 shrink-0 place-items-center rounded-[3px] transition-colors hover:bg-ink/8"
      >
        <svg viewBox="0 0 20 20" className="size-5" fill="none" aria-hidden="true">
          <path
            d="M4 14.5V9a6 6 0 0 1 12 0v5.5M2 14.5h16M8 17.75h4"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-0.5 left-[1.375rem] h-4.5 min-w-4.5 overflow-hidden rounded-[2px] bg-accent px-1 text-center text-[0.6875rem] leading-4.5 font-semibold text-white tabular-nums"
          >
            <span key={countLabel(unread)} className="count-in block">
              {countLabel(unread)}
            </span>
          </span>
        )}
      </button>
      <p role="status" className="sr-only">
        {announcement}
      </p>

      <div
        ref={sheet}
        id={sheetId}
        popover="auto"
        role="dialog"
        aria-labelledby={headingId}
        tabIndex={-1}
        style={{ "--top": `${place.top}px`, "--right": `${place.right}px` } as CSSProperties}
        onBeforeToggle={(event) => {
          if (event.newState !== "open") return;
          const box = button.current!.getBoundingClientRect();
          setPlace({
            top: box.bottom + 8,
            right: document.documentElement.clientWidth - box.right,
          });
        }}
        onToggle={(event) => {
          const opened = event.newState === "open";
          setOpen(opened);
          if (!opened) return;
          setAnswer(null);
          event.currentTarget.focus();
          load();
        }}
        className="sheet fixed inset-0 m-0 h-dvh max-h-none w-auto max-w-none flex-col bg-paper text-ink outline-none! open:flex sm:inset-auto sm:top-(--top) sm:right-(--right) sm:h-auto sm:max-h-[min(40rem,calc(100dvh-var(--top)-1.5rem))] sm:w-104 sm:rounded-[3px] sm:border sm:border-ink"
      >
        <div className="shrink-0 border-b border-ink px-5 pt-5 pb-3 sm:px-6 sm:pt-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id={headingId} className="text-3xl font-bold tracking-[-0.04em]">
              Notifications
            </h2>
            <SmallButton look="quiet" className="-mr-3 px-3 sm:hidden" onClick={close}>
              Close
            </SmallButton>
          </div>
          <div className="mt-1 flex h-8 items-center justify-between text-sm text-muted">
            <p>{unread ? `${countLabel(unread)} unread` : "Nothing unread"}</p>
            {canClear && notices && (
              <button
                type="button"
                className="rounded-[3px] py-1 font-medium text-ink underline-offset-4 hover:underline"
                onClick={() => {
                  // This button is about to go, so keep the keyboard in the panel.
                  sheet.current?.focus();
                  read({ upTo: notices[0].createdAt });
                }}
              >
                Mark all as read
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div role="status">
            {answer && (
              <p className="border-b border-hairline px-5 py-4 text-sm sm:px-6">
                {answer.text}
                {answer.boardId && (
                  <>
                    {" "}
                    <Link
                      href={`/boards/${answer.boardId}`}
                      onClick={close}
                      className="font-medium underline underline-offset-4 hover:text-accent"
                    >
                      Open board
                    </Link>
                  </>
                )}
              </p>
            )}
          </div>
          {failed && (
            <div role="alert" className="border-b border-hairline px-5 py-4 text-sm sm:px-6">
              <p className="font-medium text-danger">
                {notices ? "These may be out of date." : "Your notifications couldn't be loaded."}
              </p>
              <button
                type="button"
                className="mt-1 font-medium underline underline-offset-4"
                onClick={load}
              >
                Try again
              </button>
            </div>
          )}
          {!notices && !failed && <p className="px-5 py-10 text-sm text-muted sm:px-6">Loading…</p>}
          {notices?.length === 0 && (
            <p className="px-5 py-10 text-muted sm:px-6">You&apos;re all caught up.</p>
          )}
          {notices && notices.length > 0 && (
            <ul className="divide-y divide-hairline">
              {notices.map((notice) => (
                <Row
                  key={notice.id}
                  notice={notice}
                  onFollow={follow}
                  onRead={() => {
                    sheet.current?.focus();
                    read({ noticeId: notice.id });
                  }}
                  onAnswer={(next) => {
                    // The row is about to go, so keep the keyboard in the panel.
                    if (next) sheet.current?.focus();
                    setAnswer(next);
                  }}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}

type RowProps = {
  notice: Notice;
  onFollow: (event: MouseEvent, notice: Notice) => void;
  onRead: () => void;
  onAnswer: (answer: Answer | null) => void;
};

function Row({ notice, onFollow, onRead, onAnswer }: RowProps) {
  const { type, unread, actors, board, card, excerpt, createdAt } = notice;
  const [before, subject, after] = describeNotice(notice);
  const content = (
    <>
      {unread && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-accent" />
      )}
      <span className={unread ? "" : "opacity-40"}>
        <Initial name={actors[0]} size="medium" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm [overflow-wrap:anywhere] ${unread ? "" : "text-muted"}`}>
          {unread && <span className="sr-only">Unread: </span>}
          {before}
          <span className={unread ? "font-semibold" : "font-medium"}>{subject}</span>
          {after}
        </span>
        {excerpt && (
          <span className="mt-1 line-clamp-2 text-sm [overflow-wrap:anywhere] text-muted">
            {excerpt}
          </span>
        )}
        <span className="mt-1.5 flex items-center gap-2 text-xs text-muted">
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-[1px] ${COLOR_CLASS[board.color]}`} />
          {card && <span className="truncate">{board.title}</span>}
          {card && <span aria-hidden="true">·</span>}
          <time dateTime={createdAt} className="shrink-0">
            {timeAgo(createdAt)}
          </time>
        </span>
      </span>
    </>
  );
  const shape = "relative flex w-full gap-3 px-5 py-4 text-left sm:px-6";
  const focus = "transition-colors hover:bg-ink/4 focus-visible:-outline-offset-2";

  if (type === "invite") {
    return (
      <li className={`${shape} flex-wrap`}>
        {content}
        <InviteAnswer notice={notice} onAnswer={onAnswer} />
      </li>
    );
  }
  // They can't open the board any more, so there's nowhere to go.
  if (type === "removed") {
    return (
      <li>
        {unread ? (
          <button type="button" className={`${shape} ${focus}`} onClick={onRead}>
            {content}
          </button>
        ) : (
          <div className={shape}>{content}</div>
        )}
      </li>
    );
  }
  return (
    <li>
      <Link
        href={card
            ? `/boards/${board.id}?card=${card.id}`
            : `/boards/${board.id}${type === "mention" ? "?chat=1" : ""}`}
        prefetch={false}
        className={`${shape} ${focus}`}
        onClick={(event) => onFollow(event, notice)}
      >
        {content}
      </Link>
    </li>
  );
}

type InviteProps = { notice: Notice; onAnswer: (answer: Answer | null) => void };

function InviteAnswer({ notice: { inviteId, board }, onAnswer }: InviteProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function answer(action: typeof acceptInvite, done: Answer) {
    setError(null);
    onAnswer(null);
    startTransition(async () => {
      const message = await call(action(inviteId!));
      if (message) setError(message);
      else onAnswer(done);
    });
  }

  return (
    <div className="w-full pl-10">
      <FormError message={error} />
      <div className="mt-1 flex gap-2">
        <SmallButton
          disabled={pending}
          aria-label={`Accept invitation to ${board.title}`}
          onClick={() =>
            answer(acceptInvite, { text: `You joined “${board.title}”.`, boardId: board.id })
          }
        >
          Accept
        </SmallButton>
        <SmallButton
          look="quiet"
          disabled={pending}
          aria-label={`Decline invitation to ${board.title}`}
          onClick={() => answer(declineInvite, { text: `You declined “${board.title}”.` })}
        >
          Decline
        </SmallButton>
      </div>
    </div>
  );
}

/** Short, and only ever shown after the panel opens, so it uses the reader's own clock. */
function timeAgo(iso: string) {
  const date = new Date(iso);
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hr ago`;
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: thisYear ? undefined : "numeric",
  });
}
