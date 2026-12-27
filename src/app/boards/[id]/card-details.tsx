import type { ReactNode } from "react";
import { Dialog } from "@/components/dialog";
import { SmallButton } from "@/components/ui";
import { REPEAT_NAME, type Card } from "@/lib/board-model";
import { DueDate } from "./card-item";
import { Comments } from "./comments";
import { Initial, useAssignees } from "./people";

type Props = {
  boardId: string;
  card: Card;
  isDeleted: boolean;
  commentChanges: number;
  onClose: () => void;
};

export function DeletedNote({ children }: { children?: ReactNode }) {
  return (
    <p role="status" className="border-l-[3px] border-danger py-1 pl-3 text-sm">
      This card was deleted. {children}
    </p>
  );
}

/** A card as viewers see it, with nothing to edit. */
export function CardDetails({ boardId, card, isDeleted, commentChanges, onClose }: Props) {
  const assignees = useAssignees(card.assignees);
  return (
    <Dialog title={card.title} onClose={onClose}>
      <div className="space-y-4">
        {isDeleted && <DeletedNote />}
        {card.dueDate && (
          <p className="text-sm text-muted">
            <DueDate date={card.dueDate} />
            {card.repeat && ` · ${REPEAT_NAME[card.repeat]}`}
          </p>
        )}
        {card.description ? (
          <p className="leading-relaxed break-words whitespace-pre-wrap">{card.description}</p>
        ) : (
          <p className="text-muted">This card has no description.</p>
        )}
        {assignees.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-medium">Assigned to</h3>
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {assignees.map((person) => (
                <li key={person.id} className="flex min-w-0 items-center gap-2">
                  <Initial name={person.name} size="medium" />
                  <span className="truncate">{person.name}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {!isDeleted && (
        <Comments boardId={boardId} cardId={card.id} role="viewer" changes={commentChanges} />
      )}
      <div className="mt-8 flex justify-end">
        <SmallButton look="quiet" onClick={onClose}>
          Close
        </SmallButton>
      </div>
    </Dialog>
  );
}
