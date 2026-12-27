import type { BoardColor, SharedRole } from "@/lib/board-model";

// Notifications as the browser sees them.

export const NOTIFICATION_TYPES = [
  "assigned",
  "comment",
  "mention",
  "invite",
  "role",
  "removed",
  "joined",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** One row in the panel. Comments on one card share a row. */
export type Notice = {
  id: string;
  type: NotificationType;
  unread: boolean;
  /** When the newest part of it happened. */
  createdAt: string;
  /** Who did it, latest first. */
  actors: string[];
  board: { id: string; title: string; color: BoardColor };
  card: { id: string; title: string } | null;
  /** The start of the newest comment, or of the chat message. */
  excerpt: string | null;
  role: SharedRole | null;
  inviteId: string | null;
};
export type Notices = { unread: number; notices: Notice[] };

/** Above this, the count just says there are more. */
export const MAX_COUNT = 99;
export const countLabel = (count: number) => (count > MAX_COUNT ? `${MAX_COUNT}+` : String(count));

/** The sentence, in pieces so the thing it's about can stand out. */
export function describeNotice({ type, actors, board, card, role }: Notice): [string, string, string] {
  const [first, ...others] = actors;
  const who =
    others.length === 0
      ? first
      : others.length === 1
        ? `${first} and ${others[0]}`
        : `${first} and ${others.length} others`;
  const as = role === "editor" ? "an editor" : "a viewer";
  switch (type) {
    case "assigned":
      return [`${who} assigned you `, card?.title ?? "a card", ""];
    case "comment":
      return [`${who} commented on `, card?.title ?? "a card", ""];
    case "mention":
      return [`${who} mentioned you in the chat on `, board.title, ""];
    case "invite":
      return [`${who} invited you to `, board.title, ` as ${as}`];
    case "role":
      return [`${who} made you ${as} on `, board.title, ""];
    case "removed":
      return [`${who} removed you from `, board.title, ""];
    case "joined":
      return [`${who} joined `, board.title, ""];
  }
}
