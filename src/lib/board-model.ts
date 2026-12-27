// Shapes, limits and changes shared by the browser and the server.

export const BOARD_COLORS = ["yellow", "coral", "sky", "cobalt", "ink"] as const;
export type BoardColor = (typeof BOARD_COLORS)[number];

export const COLOR_CLASS: Record<BoardColor, string> = {
  yellow: "bg-sun",
  coral: "bg-coral",
  sky: "bg-sky",
  cobalt: "bg-accent",
  ink: "bg-ink",
};

export const MAX_NAME = 80;
export const MAX_CARD_TITLE = 300;
export const MAX_DESCRIPTION = 5000;
export const MAX_EMAIL = 254;
export const MAX_COMMENT = 2000;

export const REPEATS = ["daily", "weekly", "monthly"] as const;
export type Repeat = (typeof REPEATS)[number];

export const REPEAT_NAME: Record<Repeat, string> = {
  daily: "Every day",
  weekly: "Every week",
  monthly: "Every month",
};

/** The parts of a card that are edited together and saved with a button. */
export type CardFields = {
  id: string;
  title: string;
  description: string;
  dueDate: string | null;
  /** How often it comes back by itself. Only a card with a due date can. */
  repeat: Repeat | null;
};
/** `assignees` holds the ids of people on the board. */
export type Card = CardFields & { assignees: string[]; commentCount: number };
export type List = { id: string; title: string; cards: Card[] };
export type Board = {
  id: string;
  title: string;
  color: BoardColor;
  /** Goes up by one with every change anyone saves. */
  version: number;
  /** What the person looking at it may do. */
  role: Role;
  lists: List[];
};

/** Roles that can be given to someone. A board's owner is always the person who made it. */
export const SHARED_ROLES = ["editor", "viewer"] as const;
export type SharedRole = (typeof SHARED_ROLES)[number];
export type Role = "owner" | SharedRole;

export const ROLE_NAME: Record<Role, string> = {
  owner: "Owner",
  editor: "Editor",
  viewer: "Viewer",
};

export type Member = { id: string; label: string; role: SharedRole; isYou: boolean };
export type SentInvite = { id: string; email: string; role: SharedRole };
/** Who can open a board. Only the owner is sent the invitations. */
export type Sharing = {
  owner: string;
  members: Member[];
  invites: SentInvite[];
  /** The owner and members, as shown on cards. */
  people: Person[];
};
export type Person = { id: string; name: string };
export type Comment = {
  id: string;
  text: string;
  author: string;
  isYours: boolean;
  createdAt: string;
  edited: boolean;
};
export type Invitation = {
  id: string;
  role: SharedRole;
  from: string;
  board: { title: string; color: BoardColor };
};

export type Change =
  | { type: "updateBoard"; title: string; color: BoardColor }
  | { type: "addList"; id: string; title: string }
  | { type: "renameList"; id: string; title: string }
  | { type: "moveList"; id: string; index: number }
  // cardCount is how many cards the user could see, so unseen ones aren't deleted.
  | { type: "deleteList"; id: string; cardCount: number }
  | { type: "addCard"; id: string; listId: string; title: string; dueDate?: string }
  // Only the fields that were edited, so two people can change different ones.
  | ({ type: "updateCard"; id: string } & Partial<Omit<CardFields, "id">>)
  // One person at a time, so two people assigning at once don't undo each other.
  | { type: "assignCard"; id: string; personId: string }
  | { type: "unassignCard"; id: string; personId: string }
  | { type: "moveCard"; id: string; listId: string; index: number }
  | { type: "deleteCard"; id: string }
  // A repeating card coming back. Only the server makes this one, in src/lib/repeat.ts.
  | { type: "repeatCard"; id: string; listId: string; dueDate: string };

/** Something that was saved, as sent to everyone looking at the board. `by` is a person's id. */
export type BoardEvent = { version: number; by: string } & (
  | { type: "change"; change: Change }
  | { type: "comments"; cardId: string; commentCount: number }
  // Says only that people or roles changed. Each browser loads what it's allowed to see.
  | { type: "people" }
);

/** Puts `item` at `index`, counting positions as if it weren't in the array yet. */
export function insertAt<T>(items: T[], item: T, index: number) {
  return [...items.slice(0, index), item, ...items.slice(index)];
}

export function moveCard(lists: List[], id: string, listId: string, index: number) {
  const card = lists.flatMap((list) => list.cards).find((c) => c.id === id);
  if (!card || !lists.some((list) => list.id === listId)) return lists;
  return lists.map((list) => {
    const rest = list.cards.filter((c) => c.id !== id);
    if (list.id === listId) return { ...list, cards: insertAt(rest, card, index) };
    return rest.length === list.cards.length ? list : { ...list, cards: rest };
  });
}

export function moveList(lists: List[], id: string, index: number) {
  const list = lists.find((l) => l.id === id);
  if (!list) return lists;
  return insertAt(lists.filter((l) => l.id !== id), list, index);
}

function editCard(board: Board, id: string, edit: (card: Card) => Card): Board {
  return {
    ...board,
    lists: board.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => (card.id === id ? edit(card) : card)),
    })),
  };
}

/**
 * Applies a change to a board on screen. Applying one twice has no further
 * effect, so a change can be replayed over data that already includes it.
 */
export function applyChange(board: Board, change: Change): Board {
  const { lists } = board;
  switch (change.type) {
    case "updateBoard":
      return { ...board, title: change.title, color: change.color };
    case "addList":
      if (lists.some((list) => list.id === change.id)) return board;
      return { ...board, lists: [...lists, { id: change.id, title: change.title, cards: [] }] };
    case "renameList":
      return {
        ...board,
        lists: lists.map((l) => (l.id === change.id ? { ...l, title: change.title } : l)),
      };
    case "moveList":
      return { ...board, lists: moveList(lists, change.id, change.index) };
    case "deleteList":
      return { ...board, lists: lists.filter((list) => list.id !== change.id) };
    case "addCard": {
      if (lists.some((list) => list.cards.some((card) => card.id === change.id))) return board;
      const card: Card = {
        id: change.id,
        title: change.title,
        description: "",
        dueDate: change.dueDate ?? null,
        repeat: null,
        assignees: [],
        commentCount: 0,
      };
      return {
        ...board,
        lists: lists.map((l) => (l.id === change.listId ? { ...l, cards: [...l.cards, card] } : l)),
      };
    }
    case "updateCard": {
      const { id, title, description, repeat } = change;
      return editCard(board, id, (card) => {
        // Null means it was cleared.
        const dueDate = change.dueDate === undefined ? card.dueDate : change.dueDate;
        return {
          ...card,
          title: title ?? card.title,
          description: description ?? card.description,
          dueDate,
          repeat: !dueDate ? null : repeat === undefined ? card.repeat : repeat,
        };
      });
    }
    case "assignCard":
    case "unassignCard":
      return editCard(board, change.id, (card) => {
        const assign = change.type === "assignCard";
        if (assign && card.assignees.includes(change.personId)) return card;
        const others = card.assignees.filter((personId) => personId !== change.personId);
        return {
          ...card,
          assignees: assign ? [...others, change.personId] : others,
        };
      });
    case "moveCard":
      return { ...board, lists: moveCard(lists, change.id, change.listId, change.index) };
    case "repeatCard": {
      const { id, listId, dueDate } = change;
      const moved = { ...board, lists: moveCard(lists, id, listId, Infinity) };
      return editCard(moved, id, (card) => ({ ...card, dueDate }));
    }
    case "deleteCard":
      return {
        ...board,
        lists: lists.map((l) => ({ ...l, cards: l.cards.filter((c) => c.id !== change.id) })),
      };
  }
}

/** Applies an event that directly follows `board`. Returns null if it has to be loaded instead. */
export function applyEvent(board: Board, event: BoardEvent): Board | null {
  switch (event.type) {
    case "change":
      return { ...applyChange(board, event.change), version: event.version };
    case "comments": {
      const { cardId, commentCount, version } = event;
      return { ...editCard(board, cardId, (card) => ({ ...card, commentCount })), version };
    }
    case "people":
      return null;
  }
}
