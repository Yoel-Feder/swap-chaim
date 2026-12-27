"use client";

import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SmallButton } from "@/components/ui";
import { MAX_CARD_TITLE, type Card, type List } from "@/lib/board-model";
import { addMonths, comingDays, formatDay, monthDays } from "@/lib/dates";
import { CardMarks } from "./live-marks";
import { useReducedMotion, useToday } from "./use-browser";

const NO_DATE = "none";
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** The day under the pointer, or the nearest one when moving with the keyboard. */
const findDay: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);

/** The arrow keys move a card by a day or a week. */
const keyboardCoordinates: KeyboardCoordinateGetter = (event, { context }) => {
  const step = STEPS[event.code];
  if (!step) return;
  event.preventDefault();
  const { over, collisionRect, droppableRects } = context;
  if (!over || !collisionRect) return;
  const days = [...droppableRects.keys()].filter((id) => id !== NO_DATE).sort();
  const next = days.indexOf(over.id) + step;
  // Up from the first week leads to the cards without a date, and down leads back.
  const target = over.id === NO_DATE ? (step > 0 ? days[0] : undefined) : (days[next] ?? (step < 0 ? NO_DATE : undefined));
  const rect = target === undefined ? undefined : droppableRects.get(target);
  if (!rect) return;
  return {
    x: rect.left + (rect.width - collisionRect.width) / 2,
    y: rect.top + (rect.height - collisionRect.height) / 2,
  };
};

const nameOfDay = (id: unknown) =>
  id === NO_DATE ? "no due date" : formatDay(String(id), { weekday: "long", month: "long", day: "numeric" });

type Props = {
  lists: List[];
  /** False for viewers, who can open a card but not move it. */
  canEdit: boolean;
  onOpenCard: (id: string) => void;
  onSetDate: (id: string, dueDate: string | null) => void;
  onAddCard: (title: string, dueDate: string) => void;
  onDragStart: (id: string) => void;
  onDragStop: () => void;
};

/** The board's cards on the days they're due. Dragging one to another day changes its date. */
export function Calendar({ lists, canEdit, onOpenCard, onSetDate, onAddCard, onDragStart, onDragStop }: Props) {
  const today = useToday() ?? "2000-01-01";
  const [month, setMonth] = useState(today.slice(0, 7));
  const [addingOn, setAddingOn] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: keyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  // A phone shows only part of a month, so start at today.
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cell = grid.current?.querySelector("[data-today]");
    cell?.scrollIntoView({ block: "nearest", inline: "center" });
  }, []);

  const cards = lists.flatMap((list) => list.cards.map((card) => ({ card, list: list.title })));
  const days = monthDays(month);
  // Where repeating cards will come back, as a look ahead.
  const coming = Map.groupBy(
    cards.flatMap(({ card }) =>
      card.repeat && card.dueDate
        ? comingDays(card.dueDate, card.repeat, days[days.length - 1]).map((day) => ({ card, day }))
        : [],
    ),
    ({ day }) => day,
  );
  const byDay = Map.groupBy(cards, ({ card }) => card.dueDate ?? NO_DATE);
  const dragged = cards.find(({ card }) => card.id === draggedId);
  const nameOf = (id: unknown) => `card ${cards.find(({ card }) => card.id === id)?.card.title}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${nameOf(active.id)} is over ${nameOfDay(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over ? `Dropped ${nameOf(active.id)} on ${nameOfDay(over.id)}.` : `Dropped ${nameOf(active.id)}.`,
    onDragCancel: ({ active }) => `Move cancelled. ${nameOf(active.id)} keeps its date.`,
  };

  function stop() {
    setDraggedId(null);
    onDragStop();
  }

  const items = (day: string) =>
    byDay.get(day)?.map(({ card, list }) => (
      <CalendarCard
        key={card.id}
        card={card}
        list={list}
        late={card.dueDate !== null && card.dueDate < today}
        canEdit={canEdit}
        onOpen={() => onOpenCard(card.id)}
      />
    ));

  return (
    <DndContext
      id="calendar"
      sensors={sensors}
      collisionDetection={findDay}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "Press Space to pick up, the arrow keys to change the day, Space again to drop, or Escape to cancel. Press Enter to open the card.",
        },
      }}
      onDragStart={({ active }) => {
        setDraggedId(String(active.id));
        onDragStart(String(active.id));
      }}
      onDragEnd={({ active, over }) => {
        const card = dragged?.card;
        stop();
        if (!over || !card) return;
        const day = over.id === NO_DATE ? null : String(over.id);
        if (day !== card.dueDate) onSetDate(String(active.id), day);
      }}
      onDragCancel={stop}
    >
      {/* Relative, so the hidden labels scroll with it instead of making the page longer. */}
      <div className="relative min-w-[46rem]">
        <div className="sticky top-0 z-1 bg-paper pb-3">
          <div className="sticky left-0 flex w-fit items-center gap-1">
            <h2 className="mr-3 text-xl whitespace-nowrap font-bold tracking-[-0.03em]" aria-live="polite">
              {formatDay(`${month}-01`, { month: "long", year: "numeric" })}
            </h2>
            <SmallButton look="quiet" className="px-3" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
              ←
            </SmallButton>
            <SmallButton look="quiet" className="px-3" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
              →
            </SmallButton>
            <SmallButton look="quiet" className="px-3" onClick={() => setMonth(today.slice(0, 7))}>
              Today
            </SmallButton>
          </div>
        </div>

        {(canEdit || byDay.has(NO_DATE)) && (
          <Day id={NO_DATE} className="mb-4 min-h-12 border-t-2 border-ink pt-2">
            <h3 className="mb-1.5 text-xs font-medium text-muted">
              No due date{canEdit && " · drag a card onto a day to give it one"}
            </h3>
            <ul className="flex max-h-32 flex-wrap gap-1 overflow-y-auto [&>li]:w-44">{items(NO_DATE)}</ul>
          </Day>
        )}

        <div ref={grid} className="grid grid-cols-7 border-t border-l border-hairline">
          {days.map((day, index) => {
            const isToday = day === today;
            return (
              <Day
                key={day}
                id={day}
                isToday={isToday}
                className={`min-h-28 min-w-0 border-r border-b border-hairline p-1 group ${day.startsWith(month) ? "bg-white" : ""}`}
              >
                <h3 className="mb-1 flex h-5 items-center gap-1 px-1 text-xs text-muted">
                  <span className="sr-only">{nameOfDay(day)}</span>
                  <span aria-hidden="true" className="mr-auto">
                    {index < 7 && formatDay(day, { weekday: "short" })}
                  </span>
                  {canEdit && lists.length > 0 && (
                    <button
                      type="button"
                      aria-label={`Add a card due ${nameOfDay(day)}`}
                      title={`Add to ${lists[0].title}`}
                      onClick={() => setAddingOn(day)}
                      className="grid size-5 place-items-center rounded-[2px] text-sm opacity-0 group-hover:opacity-100 hover:bg-ink/8 hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-100"
                    >
                      +
                    </button>
                  )}
                  <span
                    aria-hidden="true"
                    className={`grid h-5 min-w-5 place-items-center rounded-[2px] tabular-nums ${isToday ? "bg-accent font-semibold text-white" : ""}`}
                  >
                    {Number(day.slice(8))}
                  </span>
                </h3>
                <ul className="space-y-1">
                  {items(day)}
                  {coming.get(day)?.map(({ card }) => (
                    <li key={card.id}>
                      <button
                        type="button"
                        title={`${card.title} comes back on this day`}
                        onClick={() => onOpenCard(card.id)}
                        className="block w-full truncate rounded-[3px] border border-dashed border-line px-2 py-1 text-left text-xs text-muted hover:border-ink hover:text-ink"
                      >
                        <span aria-hidden="true">↻ </span>
                        {card.title}
                        <span className="sr-only"> comes back</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {addingOn === day && canEdit && (
                  <NewCard
                    label={`New card in ${lists[0]?.title}, due ${nameOfDay(day)}`}
                    onAdd={(title) => onAddCard(title, day)}
                    onClose={() => setAddingOn(null)}
                  />
                )}
              </Day>
            );
          })}
        </div>
      </div>
      <DragOverlay dropAnimation={reducedMotion ? null : undefined}>
        {dragged && (
          <div className={`${face} rotate-2 cursor-grabbing border-ink shadow-[4px_4px_0_var(--color-ink)]`}>
            <p className="truncate font-medium">{dragged.card.title}</p>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

type NewCardProps = { label: string; onAdd: (title: string) => void; onClose: () => void };

/** Enter adds the card, and so does clicking away. Escape throws it out. */
function NewCard({ label, onAdd, onClose }: NewCardProps) {
  const [title, setTitle] = useState("");
  // Closing the box can also count as leaving it, and must not add the card again.
  const finished = useRef(false);
  function finish(keep = true) {
    if (finished.current) return;
    finished.current = true;
    if (keep && title.trim()) onAdd(title.trim());
    onClose();
  }
  return (
    <input
      autoFocus
      aria-label={label}
      placeholder="What needs doing?"
      maxLength={MAX_CARD_TITLE}
      value={title}
      onChange={(event) => setTitle(event.target.value)}
      onBlur={() => finish()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") finish();
        if (event.key === "Escape") finish(false);
      }}
      className="mt-1 h-8 w-full min-w-0 rounded-[3px] border border-line bg-white px-2 text-xs"
    />
  );
}

type DayProps = { id: string; isToday?: boolean; className: string; children: ReactNode };

function Day({ id, isToday, className, children }: DayProps) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section
      ref={setNodeRef}
      data-day={id}
      data-today={isToday || undefined}
      className={`${className} ${isOver ? "outline-2 -outline-offset-2 outline-accent" : ""}`}
    >
      {children}
    </section>
  );
}

const face = "rounded-[3px] border bg-paper px-2 py-1.5 text-left text-xs leading-snug";

type CardProps = { card: Card; list: string; late: boolean; canEdit: boolean; onOpen: () => void };

function CalendarCard({ card, list, late, canEdit, onOpen }: CardProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: card.id,
    disabled: !canEdit,
    attributes: { roleDescription: "card" },
  });
  return (
    <li data-glide={card.id}>
      <button
        ref={setNodeRef}
        type="button"
        {...(canEdit ? attributes : {})}
        {...listeners}
        title={`${card.title} (${list})`}
        onClick={onOpen}
        className={`${face} relative block w-full select-none hover:border-ink ${isDragging ? "border-dashed border-line opacity-40" : "border-hairline"}`}
      >
        <span className={`block truncate font-medium ${late ? "text-danger" : ""}`}>
          {card.title}
          {late && <span className="sr-only"> (was due)</span>}
        </span>
        <span className="block truncate text-muted">{list}</span>
        <CardMarks cardId={card.id} />
      </button>
    </li>
  );
}
