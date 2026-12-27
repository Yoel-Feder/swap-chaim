"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { REPEAT_NAME, type Card } from "@/lib/board-model";
import { CardMarks } from "./live-marks";
import { Initial, useAssignees } from "./people";
import { useToday } from "./use-browser";

const face = "rounded-[3px] border bg-white p-3 text-left text-sm leading-snug";

const MAX_INITIALS = 3;

export function CardFace({ card }: { card: Card }) {
  const assignees = useAssignees(card.assignees);
  return (
    <>
      {/* The padding keeps clear of the initial that can appear in the corner. */}
      <p className="pr-2 break-words whitespace-pre-wrap">{card.title}</p>
      {(card.dueDate || card.description || card.commentCount > 0 || assignees.length > 0) && (
        <div className="mt-2.5 flex min-h-5 items-center gap-2.5 text-xs text-muted">
          {card.dueDate && <DueDate date={card.dueDate} />}
          {card.repeat && (
            <svg viewBox="0 0 14 14" className="w-3.5" fill="none" role="img" aria-label={REPEAT_NAME[card.repeat]}>
              <path d="M2 7a5 5 0 0 1 8.5-3.5L12 5M12 1.5V5H8.5M12 7a5 5 0 0 1-8.5 3.5L2 9M2 12.5V9h3.5" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          )}
          {card.description && (
            <svg viewBox="0 0 14 10" className="w-3.5" role="img" aria-label="Has a description">
              <path d="M0 1h14M0 5h14M0 9h8" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          )}
          {card.commentCount > 0 && (
            <span className="flex items-center gap-1 tabular-nums">
              <svg viewBox="0 0 14 13" className="w-3.5" fill="none" aria-hidden="true">
                <path d="M1 1h12v8H6l-3 3V9H1z" stroke="currentColor" strokeWidth="1.5" />
              </svg>
              {card.commentCount}
              <span className="sr-only">{card.commentCount === 1 ? "comment" : "comments"}</span>
            </span>
          )}
          {assignees.length > 0 && (
            <span
              className="ml-auto flex items-center gap-0.5"
              title={assignees.map((person) => person.name).join(", ")}
            >
              <span className="sr-only">
                Assigned to {assignees.map((person) => person.name).join(", ")}
              </span>
              {assignees.slice(0, MAX_INITIALS).map((person) => (
                <Initial key={person.id} name={person.name} size="small" />
              ))}
              {assignees.length > MAX_INITIALS && (
                <span aria-hidden="true" className="ml-1">
                  +{assignees.length - MAX_INITIALS}
                </span>
              )}
            </span>
          )}
        </div>
      )}
    </>
  );
}

export function DueDate({ date }: { date: string }) {
  const today = useToday();
  const label = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: today && date.slice(0, 4) !== today.slice(0, 4) ? "numeric" : undefined,
  });
  if (today && date < today) {
    return <span className="font-semibold text-danger">Was due {label}</span>;
  }
  if (date === today) return <span className="font-semibold text-accent">Due today</span>;
  return <span>Due {label}</span>;
}

type Props = {
  card: Card;
  listId: string;
  /** False for viewers, who can open a card but not move it. */
  canEdit: boolean;
  disabled: boolean;
  onOpen: () => void;
};

export function CardItem({ card, listId, canEdit, disabled, onOpen }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: "card", listId },
    disabled: canEdit ? { droppable: disabled } : true,
  });

  if (!canEdit) {
    return (
      <li data-glide={card.id}>
        <button
          type="button"
          onClick={onOpen}
          className={`${face} relative block w-full border-hairline hover:border-ink`}
        >
          <CardFace card={card} />
          <CardMarks cardId={card.id} />
        </button>
      </li>
    );
  }

  return (
    <li data-glide={card.id}>
      <div
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        aria-roledescription="card"
        onClick={onOpen}
        onKeyDown={(event) => {
          // Space picks the card up; Enter opens it, unless it's being moved.
          if (event.key === "Enter" && !isDragging) {
            // Otherwise the same key press also submits the form that opens.
            event.preventDefault();
            onOpen();
          } else {
            listeners?.onKeyDown?.(event);
          }
        }}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={`${face} relative cursor-pointer select-none hover:border-ink ${isDragging ? "border-dashed border-line opacity-40" : "border-hairline"}`}
      >
        <CardFace card={card} />
        <CardMarks cardId={card.id} />
      </div>
    </li>
  );
}

/** The copy that follows the pointer. */
export function DraggedCard({ card }: { card: Card }) {
  return (
    <div className={`${face} rotate-2 cursor-grabbing border-ink shadow-[4px_4px_0_var(--color-ink)]`}>
      <CardFace card={card} />
    </div>
  );
}
