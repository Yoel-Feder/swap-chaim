"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Active,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type Over,
} from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext } from "@dnd-kit/sortable";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog } from "@/components/dialog";
import { Logo } from "@/components/logo";
import { SmallButton } from "@/components/ui";
import {
  COLOR_CLASS,
  MAX_NAME,
  moveCard,
  type Board,
  type Card,
  type Change,
  type List,
  type Sharing,
} from "@/lib/board-model";
import { countLabel } from "@/lib/notification-model";
import type { Command } from "@/lib/voice-commands";
import { Bell } from "../../notifications/bell";
import { BoardSettings } from "./board-settings";
import { isDeletedByWaiting } from "./board-state";
import { Calendar } from "./calendar";
import { celebrate, isFinishedList } from "./celebrate";
import { CardDetails } from "./card-details";
import { CardDialog } from "./card-dialog";
import { ChatPanel } from "./chat-panel";
import { DraggedCard } from "./card-item";
import { findCollisions, isList, keyboardCoordinates } from "./drag";
import { glide } from "./glide";
import { InlineForm } from "./inline-form";
import { ListColumn } from "./list-column";
import { LiveContext, PeopleHere } from "./live-marks";
import { ShareButton } from "./share-dialog";
import { PeopleContext } from "./people";
import { newId, useBoard } from "./use-board";
import { useReducedMotion } from "./use-browser";
import { useChat } from "./use-chat";
import { useLive } from "./use-live";
import { VoiceControl } from "./voice-control";

type Props = { board: Board; sharing: Sharing; unread: number; unreadMessages: number };

export function BoardView({ board: fromServer, sharing, unread, unreadMessages }: Props) {
  const { state, board, dispatch, change, error, setError } = useBoard(fromServer);
  const clearError = () => setError(null);
  // While a card is dragged, the lists as they'd be if it were dropped now.
  const [preview, setPreview] = useState<List[] | null>(null);
  const [dragging, setDragging] = useState<{ id: string; type: "card" | "list" } | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  // A link to a card opens it. The address then goes back to the board's own, so the
  // same link works again after the card is closed.
  const search = useSearchParams();
  const linkedCardId = search.get("card");
  const [lastLinked, setLastLinked] = useState<string | null>(null);
  if (linkedCardId !== lastLinked) {
    setLastLinked(linkedCardId);
    if (linkedCardId) setOpenCardId(linkedCardId);
  }
  // The same goes for a link to the chat.
  const linkedChat = search.has("chat");
  const [chatOpen, setChatOpen] = useState(linkedChat);
  const [lastLinkedChat, setLastLinkedChat] = useState(linkedChat);
  if (linkedChat !== lastLinkedChat) {
    setLastLinkedChat(linkedChat);
    if (linkedChat) setChatOpen(true);
  }
  useEffect(() => {
    if (linkedCardId || linkedChat) window.history.replaceState(null, "", window.location.pathname);
  }, [linkedCardId, linkedChat]);
  // The open card as last seen, so it stays readable if someone deletes it.
  const [lastOpenCard, setLastOpenCard] = useState<Card | null>(null);
  const [view, setView] = useState<"board" | "calendar">("board");
  const [deletingListId, setDeletingListId] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const canEdit = board.role !== "viewer";

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short press, so a swipe still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: keyboardCoordinates,
      scrollBehavior: "auto",
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  const lists = preview ?? board.lists;
  const cards = lists.flatMap((list) => list.cards);
  const draggedCard = dragging?.type === "card" && cards.find((card) => card.id === dragging.id);
  const foundCard = cards.find((card) => card.id === openCardId);
  if (foundCard && foundCard !== lastOpenCard) setLastOpenCard(foundCard);
  const openCard = foundCard ?? (lastOpenCard?.id === openCardId ? lastOpenCard : null);
  const isCardDeleted = openCard !== null && !foundCard;
  const deletingList = board.lists.find((list) => list.id === deletingListId);
  const listOf = (cardId: unknown) =>
    lists.find((list) => list.cards.some((card) => card.id === cardId));

  const main = useRef<HTMLElement>(null);
  const live = useLive({
    board,
    people: sharing.people,
    openCardId: foundCard ? openCardId : null,
    onEvent: (event, mark) => {
      if (event.type === "change") celebrateIfFinished(event.change);
      glide(main.current, () =>
        flushSync(() => {
          dispatch({ type: "event", event });
          mark();
        }),
      );
    },
    onLatest: (version) => dispatch({ type: "latest", version }),
  });
  const chat = useChat({
    boardId: board.id,
    initialUnread: unreadMessages,
    changes: live.chatChanges,
    open: chatOpen,
  });
  const { others, traces } = live;
  const marks = useMemo(() => ({ others, traces }), [others, traces]);

  // Other people's changes wait until the drag is over, unless they delete what's being dragged.
  const dragIsOver = dragging !== null && state.held && isDeletedByWaiting(state, dragging.id);
  const lostDrag = dragIsOver ? dragging.type : null;
  useEffect(() => {
    if (!lostDrag) return;
    // The drag library has no way to cancel, other than the key a person would press.
    document.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", key: "Escape" }));
    setError(`Someone deleted the ${lostDrag} you were moving.`);
  }, [lostDrag, setError]);

  /** Call it before the change shows, to see where the card came from. */
  function celebrateIfFinished(saved: Change) {
    if (saved.type !== "moveCard") return;
    const to = board.lists.find((list) => list.id === saved.listId);
    const isNew = to && !to.cards.some((card) => card.id === saved.id);
    if (isNew && isFinishedList(to.title)) celebrate(saved.id);
  }

  function move(id: string, listId: string, index: number) {
    const moved: Change = { type: "moveCard", id, listId, index };
    celebrateIfFinished(moved);
    change(moved);
  }

  function obey(command: Command) {
    switch (command.type) {
      case "addCard":
        return change({
          type: "addCard",
          id: newId(),
          listId: command.list.id,
          title: command.title,
          ...(command.dueDate && { dueDate: command.dueDate }),
        });
      case "setDate":
        return change({ type: "updateCard", id: command.id, dueDate: command.dueDate });
      case "addList":
        return change({ type: "addList", id: newId(), title: command.title });
      case "moveCard": {
        const others = command.list.cards.filter((card) => card.id !== command.id);
        const { id, list } = command;
        return move(id, list.id, others.length);
      }
      case "openCard":
        return setOpenCardId(command.id);
    }
  }

  function stopDragging() {
    setDragging(null);
    setPreview(null);
    dispatch({ type: "hold", held: false });
  }

  function dragOver({ active, over }: DragOverEvent) {
    if (!over || isList(active)) return;
    const from = listOf(active.id);
    const to = isList(over) ? lists.find((list) => list.id === over.id) : listOf(over.id);
    if (!from || !to || from === to) return;
    const overIndex = to.cards.findIndex((card) => card.id === over.id);
    const activeTop = active.rect.current.translated?.top ?? 0;
    const below = activeTop > over.rect.top + over.rect.height / 2;
    const index = overIndex === -1 ? to.cards.length : overIndex + (below ? 1 : 0);
    setPreview(moveCard(lists, String(active.id), to.id, index));
  }

  function dragEnd({ active, over }: DragEndEvent) {
    stopDragging();
    if (!over) return;
    const id = String(active.id);

    if (isList(active)) {
      const index = lists.findIndex((list) => list.id === over.id);
      if (index !== -1 && lists[index].id !== id) change({ type: "moveList", id, index });
      return;
    }

    const list = listOf(id);
    if (!list) return;
    const overIndex = list.cards.findIndex((card) => card.id === over.id);
    const index = overIndex === -1 ? list.cards.findIndex((card) => card.id === id) : overIndex;
    const before = board.lists.find((l) => l.id === list.id);
    if (before?.cards[index]?.id === id) return;
    move(id, list.id, index);
  }

  function nameOf(item: Active | Over) {
    if (isList(item)) return `list ${lists.find((list) => list.id === item.id)?.title}`;
    return `card ${cards.find((card) => card.id === item.id)?.title}`;
  }
  function placeOf(over: Over) {
    if (isList(over)) return nameOf(over);
    const list = listOf(over.id);
    const position = (list?.cards.findIndex((card) => card.id === over.id) ?? 0) + 1;
    return `position ${position} in list ${list?.title}`;
  }
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${nameOf(active)} is over ${placeOf(over)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over ? `Dropped ${nameOf(active)} at ${placeOf(over)}.` : `Dropped ${nameOf(active)}.`,
    onDragCancel: ({ active }) => `Move cancelled. ${nameOf(active)} is back where it was.`,
  };

  return (
    <PeopleContext value={sharing.people}>
      <LiveContext value={marks}>
        <div className="flex h-dvh flex-col">
          {/* The color drains out of the bar while there's no connection. */}
          <div className={`h-2 shrink-0 py-[2px] ${COLOR_CLASS[board.color]}`}>
            <div
              className={`h-full origin-right bg-paper transition-transform duration-700 ease-out ${live.offline ? "" : "scale-x-0"}`}
            />
          </div>
          <header className="shrink-0 px-5 pt-5 pb-4 sm:px-10 sm:pt-6 sm:pb-6">
            <div className="flex h-10 items-center justify-between">
              <div className="flex items-center gap-6">
                <Logo />
                <Link href="/" className="rounded-[3px] text-sm font-medium text-muted hover:text-ink">
                  ← Boards
                </Link>
              </div>
              <div className="flex items-center gap-1">
                {!canEdit && <p className="mr-2 hidden text-sm text-muted sm:block">View only</p>}
                <ShareButton board={board} sharing={sharing} />
                {board.role === "owner" && (
                  <BoardSettings
                    board={board}
                    onSave={(fields) => change({ type: "updateBoard", ...fields })}
                  />
                )}
                <Bell
                  unread={unread}
                  openCardId={foundCard ? openCardId : null}
                  here={{
                    boardId: board.id,
                    openCard: setOpenCardId,
                    openChat: () => setChatOpen(true),
                  }}
                />
              </div>
            </div>
            <h1 className="mt-4 line-clamp-2 text-4xl font-bold tracking-[-0.045em] break-words sm:text-6xl sm:leading-[1.05]">
              {board.title}
            </h1>
            <div className="mt-2 flex min-h-10 flex-wrap items-center gap-x-1 text-sm text-muted sm:mt-3 sm:gap-x-3">
              <div role="group" aria-label="View" className="flex gap-1 sm:mr-2">
                {(["board", "calendar"] as const).map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={view === name}
                    onClick={() => setView(name)}
                    className={`h-9 rounded-[3px] border px-3 font-medium capitalize transition-colors ${view === name ? "border-ink bg-white text-ink" : "border-hairline hover:border-ink hover:text-ink"}`}
                  >
                    {name}
                  </button>
                ))}
              </div>
              {canEdit && <VoiceControl lists={board.lists} onCommand={obey} />}
              <SmallButton
                look="quiet"
                className="h-9 px-2 sm:px-3"
                aria-expanded={chatOpen}
                aria-label={chat.unread ? `Chat, ${countLabel(chat.unread)} unread` : "Chat"}
                onClick={() => setChatOpen(!chatOpen)}
              >
                Chat
                {chat.unread > 0 && (
                  <span className="ml-2 rounded-[2px] bg-accent px-1 text-xs leading-5 text-white tabular-nums">
                    {countLabel(chat.unread)}
                  </span>
                )}
              </SmallButton>
              <PeopleHere />
              <p role="status">
                {live.offline
                  ? "Reconnecting…"
                  : live.missed > 0 &&
                    `${live.missed} ${live.missed === 1 ? "change" : "changes"} while you were away`}
              </p>
              <p role="status" className="sr-only">
                {live.announcement}
              </p>
            </div>
          </header>

          <main
            ref={main}
            className={`min-h-0 flex-1 overflow-x-auto px-5 pb-6 sm:px-10 ${dragging || view === "calendar" ? "" : "snap-x snap-mandatory sm:snap-none"}`}
          >
            {view === "calendar" ? (
              <Calendar
                lists={board.lists}
                canEdit={canEdit}
                onOpenCard={(id) => {
                  clearError();
                  setOpenCardId(id);
                }}
                onSetDate={(id, dueDate) => change({ type: "updateCard", id, dueDate })}
                onAddCard={(title, dueDate) =>
                  change({ type: "addCard", id: newId(), listId: board.lists[0].id, title, dueDate })
                }
                onDragStart={(id) => {
                  setDragging({ id, type: "card" });
                  dispatch({ type: "hold", held: true });
                }}
                onDragStop={stopDragging}
              />
            ) : (
              <DndContext
                id={`board-${board.id}`}
                sensors={sensors}
                collisionDetection={findCollisions}
                accessibility={{
                  announcements,
                  screenReaderInstructions: {
                    draggable:
                      "Press Space to pick up, the arrow keys to move, Space again to drop, or Escape to cancel. On a card, press Enter to open it.",
                  },
                }}
                onDragStart={({ active }) => {
                  setDragging({ id: String(active.id), type: isList(active) ? "list" : "card" });
                  dispatch({ type: "hold", held: true });
                }}
                onDragOver={dragOver}
                onDragEnd={dragEnd}
                onDragCancel={stopDragging}
              >
                <SortableContext
                  items={lists.map((list) => list.id)}
                  strategy={horizontalListSortingStrategy}
                >
                  <ul className="flex h-full w-max items-start gap-6">
                    {lists.map((list) => (
                      <ListColumn
                        key={list.id}
                        list={list}
                        canEdit={canEdit}
                        movingList={dragging?.type === "list"}
                        onRename={(title) => change({ type: "renameList", id: list.id, title })}
                        onDelete={() => {
                          if (list.cards.length) setDeletingListId(list.id);
                          else change({ type: "deleteList", id: list.id, cardCount: 0 });
                        }}
                        onAddCard={(title) =>
                          change({ type: "addCard", id: newId(), listId: list.id, title })
                        }
                        onOpenCard={(id) => {
                          clearError();
                          setOpenCardId(id);
                        }}
                      />
                    ))}
                    {canEdit && (
                      <li className="w-[82vw] max-w-72 shrink-0 snap-center border-t-2 border-hairline pt-2 sm:w-72">
                        <InlineForm
                          label="Add list"
                          placeholder="List name"
                          maxLength={MAX_NAME}
                          onAdd={(title) => change({ type: "addList", id: newId(), title })}
                        />
                      </li>
                    )}
                  </ul>
                </SortableContext>
                <DragOverlay dropAnimation={reducedMotion ? null : undefined}>
                  {draggedCard && <DraggedCard card={draggedCard} />}
                </DragOverlay>
              </DndContext>
            )}
          </main>

          <div role="alert">
            {error && (
              <div className="fixed inset-x-4 bottom-4 z-20 mx-auto flex max-w-lg items-center justify-between gap-4 rounded-[3px] bg-ink py-2 pr-2 pl-4 text-sm text-white">
                <p>{error}</p>
                <SmallButton look="quiet" className="text-white hover:bg-white/15" onClick={clearError}>
                  Dismiss
                </SmallButton>
              </div>
            )}
          </div>

          {chatOpen && (
            <ChatPanel
              messages={chat.messages}
              failed={chat.failed}
              canWrite={canEdit}
              you={live.you}
              typing={live.typing}
              onTyping={live.sendTyping}
              onSend={chat.send}
              onReact={chat.react}
              onClose={() => setChatOpen(false)}
            />
          )}
          {openCard && !canEdit && (
            <CardDetails
              key={openCard.id}
              boardId={board.id}
              card={openCard}
              isDeleted={isCardDeleted}
              commentChanges={live.commentChanges[openCard.id] ?? 0}
              onClose={() => setOpenCardId(null)}
            />
          )}
          {openCard && canEdit && (
            <CardDialog
              key={openCard.id}
              boardId={board.id}
              role={board.role}
              card={openCard}
              listTitle={listOf(openCard.id)?.title ?? ""}
              isDeleted={isCardDeleted}
              editor={live.editors[openCard.id] ?? "Someone"}
              commentChanges={live.commentChanges[openCard.id] ?? 0}
              saveError={error}
              onSave={(fields) => change({ type: "updateCard", id: openCard.id, ...fields })}
              onAssign={(personId, assign) =>
                change({ type: assign ? "assignCard" : "unassignCard", id: openCard.id, personId })
              }
              onDelete={() => {
                setOpenCardId(null);
                change({ type: "deleteCard", id: openCard.id });
              }}
              onClose={() => setOpenCardId(null)}
            />
          )}
          {deletingList && canEdit && (
            <ConfirmDialog
              title="Delete this list?"
              confirmLabel="Delete list"
              onConfirm={() => {
                setDeletingListId(null);
                change({
                  type: "deleteList",
                  id: deletingList.id,
                  cardCount: deletingList.cards.length,
                });
              }}
              onClose={() => setDeletingListId(null)}
            >
              “{deletingList.title}” and its{" "}
              {deletingList.cards.length === 1 ? "card" : `${deletingList.cards.length} cards`} will be
              deleted. This can&apos;t be undone.
            </ConfirmDialog>
          )}
        </div>
      </LiveContext>
    </PeopleContext>
  );
}
