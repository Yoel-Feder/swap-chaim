"use client";

import { useRef, useState, type FormEvent } from "react";
import { ConfirmDialog, Dialog } from "@/components/dialog";
import { Field, FormError, SmallButton } from "@/components/ui";
import {
  MAX_CARD_TITLE,
  MAX_DESCRIPTION,
  REPEAT_NAME,
  REPEATS,
  type Card,
  type CardFields,
  type Repeat,
  type Role,
} from "@/lib/board-model";
import { DeletedNote } from "./card-details";
import { Comments, hasUnsentComment } from "./comments";
import { AssigneePicker } from "./people";

type Fields = Omit<CardFields, "id">;
const FIELD_NAMES = ["title", "description", "dueDate", "repeat"] as const;
type FieldName = (typeof FIELD_NAMES)[number];

/** What you typed in a field, and what the card said when you started. */
type Draft = { text: string; from: string };

type Props = {
  boardId: string;
  role: Role;
  card: Card;
  listTitle: string;
  /** True once someone else has deleted it. `card` is then how it last was. */
  isDeleted: boolean;
  /** The name of whoever else last edited it. */
  editor: string;
  commentChanges: number;
  /** Why the last change to the board wasn't saved. */
  saveError: string | null;
  onSave: (fields: Partial<Fields>) => void;
  onAssign: (personId: string, assign: boolean) => void;
  onDelete: () => void;
  onClose: () => void;
};

export function CardDialog({
  boardId,
  role,
  card,
  listTitle,
  isDeleted,
  editor,
  commentChanges,
  saveError,
  onSave,
  onAssign,
  onDelete,
  onClose,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<"delete" | "discard" | null>(null);
  // Fields without a draft show the card as it is now, including other people's edits.
  const [drafts, setDrafts] = useState<Partial<Record<FieldName, Draft>>>({});
  const comments = useRef<HTMLDivElement>(null);

  const current = (name: FieldName) => card[name] ?? "";
  const shown = (name: FieldName) => drafts[name]?.text ?? current(name);
  const isEdited = (name: FieldName) => shown(name).trim() !== current(name);
  const unsent = () => comments.current !== null && hasUnsentComment(comments.current);

  const type = (name: FieldName, text: string) =>
    setDrafts((all) => ({ ...all, [name]: { text, from: all[name]?.from ?? current(name) } }));

  /** Asks first if there are unsaved edits. */
  function canClose() {
    const edited = FIELD_NAMES.some(isEdited) || unsent();
    if (edited) setAsking("discard");
    return !edited;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isDeleted) return;
    if (!shown("title").trim()) return setError("Give the card a title.");
    setError(null);
    // Only what you edited, so it doesn't undo someone else's edit to another field.
    const fields: Partial<Fields> = {};
    if (isEdited("title")) fields.title = shown("title").trim();
    if (isEdited("description")) fields.description = shown("description").trim();
    if (isEdited("dueDate")) fields.dueDate = shown("dueDate") || null;
    if (isEdited("repeat") && shown("dueDate")) fields.repeat = (shown("repeat") || null) as Repeat | null;
    if (Object.keys(fields).length) onSave(fields);
    // The card is saved, but a comment still being written would be lost.
    if (unsent()) setAsking("discard");
    else onClose();
  }

  /** Shown when someone else changed a field you're in the middle of editing. */
  function conflict(name: FieldName, label: string) {
    const draft = drafts[name];
    if (isDeleted || !draft || draft.from === current(name) || !isEdited(name)) return null;
    return (
      <div role="status" className="mt-2 border-l-[3px] border-accent py-1 pl-3 text-sm">
        <p>
          {editor} {current(name) ? `changed the ${label} to:` : `cleared the ${label}.`}
        </p>
        {current(name) && (
          <p className="mt-1 line-clamp-4 break-words whitespace-pre-wrap text-muted">
            {current(name)}
          </p>
        )}
        <div className="mt-1 -ml-3 flex">
          <SmallButton
            look="quiet"
            className="px-3"
            onClick={() => setDrafts((all) => ({ ...all, [name]: undefined }))}
          >
            Use theirs
          </SmallButton>
          <SmallButton
            look="quiet"
            className="px-3"
            onClick={() =>
              setDrafts((all) => ({ ...all, [name]: { text: draft.text, from: current(name) } }))
            }
          >
            Keep mine
          </SmallButton>
        </div>
      </div>
    );
  }

  return (
    <>
      <Dialog title="Edit card" onClose={onClose} canClose={canClose}>
        <form onSubmit={submit} className="space-y-6">
          {isDeleted && <DeletedNote>Copy anything you need before you close it.</DeletedNote>}
          <div>
            <Field
              label="Title"
              name="title"
              value={shown("title")}
              onChange={(event) => type("title", event.target.value)}
              readOnly={isDeleted}
              maxLength={MAX_CARD_TITLE}
              autoComplete="off"
            />
            {conflict("title", "title")}
          </div>
          <div>
            <label htmlFor="description" className="mb-2 block text-sm font-medium">
              Description
            </label>
            <textarea
              id="description"
              name="description"
              rows={5}
              value={shown("description")}
              onChange={(event) => type("description", event.target.value)}
              readOnly={isDeleted}
              maxLength={MAX_DESCRIPTION}
              className="block w-full resize-y rounded-[3px] border border-line bg-white p-3.5 text-base hover:border-ink"
            />
            {conflict("description", "description")}
          </div>
          <div>
            <Field
              label="Due date"
              name="dueDate"
              type="date"
              value={shown("dueDate")}
              onChange={(event) => type("dueDate", event.target.value)}
              readOnly={isDeleted}
              max="9999-12-31"
              required={false}
            />
            {conflict("dueDate", "due date")}
          </div>
          <div>
            <label htmlFor="repeat" className="mb-2 block text-sm font-medium">
              Repeat
            </label>
            <select
              id="repeat"
              name="repeat"
              value={shown("dueDate") ? shown("repeat") : ""}
              onChange={(event) => type("repeat", event.target.value)}
              disabled={isDeleted || !shown("dueDate")}
              aria-describedby="repeat-hint"
              className="h-12 w-full rounded-[3px] border border-line bg-white px-3 text-base hover:border-ink disabled:opacity-60"
            >
              <option value="">Doesn’t repeat</option>
              {REPEATS.map((repeat) => (
                <option key={repeat} value={repeat}>
                  {REPEAT_NAME[repeat]}
                </option>
              ))}
            </select>
            <p id="repeat-hint" className="mt-2 text-sm text-muted">
              {!shown("dueDate")
                ? "Give the card a due date to repeat it."
                : isEdited("repeat") && shown("repeat")
                  ? `It will come back to “${listTitle}” by itself, counting from the due date.`
                  : "A repeating card comes back to its list by itself on its next day."}
            </p>
            {conflict("repeat", "repeat")}
          </div>
          {!isDeleted && <AssigneePicker assignees={card.assignees} onToggle={onAssign} />}
          <FormError message={error ?? saveError} />
          {isDeleted ? (
            <div key="deleted" className="flex justify-end">
              <SmallButton look="quiet" onClick={onClose}>
                Close
              </SmallButton>
            </div>
          ) : (
            <div key="actions" className="flex flex-wrap justify-between gap-2">
              <SmallButton look="quietDanger" className="-ml-4" onClick={() => setAsking("delete")}>
                Delete card
              </SmallButton>
              <div className="flex gap-2">
                <SmallButton look="quiet" onClick={() => canClose() && onClose()}>
                  Cancel
                </SmallButton>
                <SmallButton type="submit">Save</SmallButton>
              </div>
            </div>
          )}
        </form>
        <div ref={comments}>
          <Comments boardId={boardId} cardId={card.id} role={role} changes={commentChanges} />
        </div>
      </Dialog>
      {asking === "delete" && !isDeleted && (
        <ConfirmDialog
          title="Delete this card?"
          confirmLabel="Delete card"
          onConfirm={onDelete}
          onClose={() => setAsking(null)}
        >
          “{card.title}”{card.commentCount > 0 && " and its comments"} will be deleted. This
          can&apos;t be undone.
        </ConfirmDialog>
      )}
      {asking === "discard" && (
        <ConfirmDialog
          title="Discard your changes?"
          confirmLabel="Discard changes"
          cancelLabel="Keep editing"
          onConfirm={onClose}
          onClose={() => setAsking(null)}
        >
          You have edits or a comment on this card that haven&apos;t been saved.
        </ConfirmDialog>
      )}
    </>
  );
}
