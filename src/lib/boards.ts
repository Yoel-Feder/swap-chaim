import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { auth } from "@/lib/auth";
import {
  BOARD_COLORS,
  insertAt,
  MAX_CARD_TITLE,
  MAX_DESCRIPTION,
  MAX_NAME,
  REPEATS,
  type Board,
  type BoardColor,
  type CardFields,
  type Change,
  type Repeat,
  type Role,
  type SharedRole,
} from "@/lib/board-model";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { nextVersion, publish, tellPeople } from "@/lib/live";
import { addNotifications, peopleNotified } from "@/lib/notify";

// Every read and write of a board goes through this file, sharing.ts or comments.ts,
// and each one checks who is logged in and what their role on the board lets them do.

/** An error whose message is safe to show to the user. */
export class BoardError extends Error {}

export const gone = () => new BoardError("That no longer exists, so the change wasn't saved.");
export const invalid = () => new BoardError("That change isn't valid, so it wasn't saved.");

export const getUser = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session && { id: session.user.id, email: session.user.email };
});

export async function requireUserId() {
  const user = await getUser();
  if (!user) throw new BoardError("You've been logged out. Log in again to save changes.");
  return user.id;
}

/** Who is asking for live updates, and whether they can open the board. */
export async function getLiveAccess(boardId: string) {
  // Checked again and again while a board is open, which mustn't keep a login alive.
  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableRefresh: true },
  });
  if (!session) return { userId: null, version: null };
  const userId = session.user.id;
  // Someone's own notifications, which only need a login.
  if (!boardId) return { userId, version: null };
  const board = await db.board.findFirst({
    where: { id: boardId, ...visibleTo(userId) },
    select: { version: true },
  });
  return { userId, version: board?.version ?? null };
}

/** Matches boards someone owns or has joined. An invitation alone isn't enough. */
export const visibleTo = (userId: string) => ({
  OR: [{ userId }, { members: { some: { userId } } }],
});

/** Reads a stored role. Anything unexpected gets the least access. */
export const sharedRole = (role: string): SharedRole => (role === "editor" ? "editor" : "viewer");

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

/** Throws unless the user has at least this role. Returns the board's id. */
export async function requireRole(
  tx: Prisma.TransactionClient,
  boardId: unknown,
  userId: string,
  needed: Role,
) {
  const board = await tx.board.findFirst({
    where: { id: id(boardId), ...visibleTo(userId) },
    select: { id: true, userId: true, members: { where: { userId }, select: { role: true } } },
  });
  if (!board) throw gone();
  const role = board.userId === userId ? "owner" : sharedRole(board.members[0].role);
  if (RANK[role] < RANK[needed]) {
    throw new BoardError(
      needed === "owner"
        ? "Only the board's owner can do that."
        : "You can view this board but not change it, so that wasn't saved.",
    );
  }
  return board.id;
}

// Server actions can be called with anything, so TypeScript's types don't hold here.
function text(value: unknown, max: number) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed || trimmed.length > max) throw invalid();
  return trimmed;
}

export function id(value: unknown) {
  if (typeof value !== "string" || !/^[a-z0-9]{20,40}$/.test(value)) throw invalid();
  return value;
}

function index(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw invalid();
  return value as number;
}

function color(value: unknown) {
  if (!BOARD_COLORS.includes(value as BoardColor)) throw invalid();
  return value as BoardColor;
}

function description(value: unknown) {
  if (typeof value !== "string" || value.length > MAX_DESCRIPTION) throw invalid();
  return value.trim();
}

function dueDate(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid();
  const date = new Date(`${value}T00:00:00Z`);
  // Rejects days that don't exist, such as February 30.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw invalid();
  return value;
}

function repeat(value: unknown) {
  if (value !== null && !REPEATS.includes(value as Repeat)) throw invalid();
  return value as Repeat | null;
}

export async function getBoards() {
  const userId = await requireUserId();
  const boards = await db.board.findMany({
    where: visibleTo(userId),
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      title: true,
      color: true,
      userId: true,
      user: { select: { email: true } },
      members: { where: { userId }, select: { role: true } },
      lists: { orderBy: { position: "asc" }, select: { _count: { select: { cards: true } } } },
    },
  });
  return boards.map(({ lists, ...board }) => ({
    id: board.id,
    title: board.title,
    color: board.color as BoardColor,
    /** Set on boards that belong to someone else. */
    shared:
      board.userId === userId
        ? null
        : { owner: board.user.email, role: sharedRole(board.members[0].role) },
    cardCounts: lists.map((list) => list._count.cards),
  }));
}

/** Returns null for a board that doesn't exist or isn't shared with this user. */
export const getBoard = cache(async (boardId: string): Promise<Board | null> => {
  const userId = await requireUserId();
  // In a transaction, so the version matches the lists and cards it comes with.
  const board = await db.$transaction((tx) =>
    tx.board.findFirst({
      where: { id: boardId, ...visibleTo(userId) },
      select: {
        id: true,
        title: true,
        color: true,
        version: true,
        userId: true,
        members: { where: { userId }, select: { role: true } },
        lists: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            title: true,
            cards: {
              orderBy: { position: "asc" },
              select: {
                id: true,
                title: true,
                description: true,
                dueDate: true,
                repeat: true,
                assignees: { orderBy: { createdAt: "asc" }, select: { userId: true } },
                _count: { select: { comments: true } },
              },
            },
          },
        },
      },
    }),
  );
  return (
    board && {
      id: board.id,
      title: board.title,
      color: board.color as BoardColor,
      version: board.version,
      role: board.userId === userId ? "owner" : sharedRole(board.members[0].role),
      lists: board.lists.map((list) => ({
        ...list,
        cards: list.cards.map(({ assignees, _count, ...card }) => ({
          ...card,
          repeat: card.repeat as Repeat | null,
          assignees: assignees.map((assignee) => assignee.userId),
          commentCount: _count.comments,
        })),
      })),
    }
  );
});

export async function createBoard(input: { title: string; color: BoardColor }) {
  const userId = await requireUserId();
  const board = await db.board.create({
    data: {
      userId,
      title: text(input.title, MAX_NAME),
      color: color(input.color),
      lists: {
        create: ["To do", "Doing", "Done"].map((title, position) => ({ title, position })),
      },
    },
  });
  return board.id;
}

export async function deleteBoard(boardId: string) {
  const userId = await requireUserId();
  const told = await db.$transaction(async (tx) => {
    const board = await requireRole(tx, boardId, userId, "owner");
    const people = await peopleNotified(tx, { boardId: board });
    await tx.board.delete({ where: { id: board } });
    return people;
  });
  // Nobody can open it any more, so this disconnects everyone.
  publish(boardId, { type: "people", version: 0, by: userId });
  tellPeople(told);
}

/** Saves a change and sends it to everyone on the board. Returns the board's new version. */
export async function saveChange(boardId: string, change: Change) {
  const userId = await requireUserId();
  // People whose notifications this changes.
  const told = new Set<string>();
  const saved = await db.$transaction(async (tx) => {
    const applied = await applyToDatabase(tx, userId, boardId, change, told);
    return { change: applied, version: await nextVersion(tx, boardId) };
  });
  publish(boardId, { type: "change", by: userId, ...saved });
  tellPeople(told);
  return saved.version;
}

/** Returns the change as it was saved: checked, trimmed, and with nothing extra in it. */
async function applyToDatabase(
  tx: Prisma.TransactionClient,
  userId: string,
  boardId: string,
  change: Change,
  told: Set<string>,
): Promise<Change> {
  // The board's name and color are the owner's. Editors change what's on it.
  const needed = change.type === "updateBoard" ? "owner" : "editor";
  const board = { id: await requireRole(tx, boardId, userId, needed) };

  // From here on, every query is limited to this board.
  const listWhere = (listId: unknown) => ({ id: id(listId), boardId: board.id });
  const cardWhere = (cardId: unknown) => ({ id: id(cardId), list: { boardId: board.id } });
  const tell = (people: string[]) => people.forEach((person) => told.add(person));
  const mustMatch = ({ count }: { count: number }) => {
    if (!count) throw gone();
  };

  switch (change.type) {
    case "updateBoard": {
      const data = { title: text(change.title, MAX_NAME), color: color(change.color) };
      await tx.board.update({ where: { id: board.id }, data });
      return { type: "updateBoard", ...data };
    }

    case "addList": {
      const last = await tx.list.aggregate({
        where: { boardId: board.id },
        _max: { position: true },
      });
      const data = { id: id(change.id), title: text(change.title, MAX_NAME) };
      await tx.list.create({
        data: { ...data, boardId: board.id, position: (last._max.position ?? -1) + 1 },
      });
      return { type: "addList", ...data };
    }

    case "renameList": {
      const data = { title: text(change.title, MAX_NAME) };
      mustMatch(await tx.list.updateMany({ where: listWhere(change.id), data }));
      return { type: "renameList", id: change.id, ...data };
    }

    case "moveList": {
      const list = await tx.list.findFirst({ where: listWhere(change.id) });
      if (!list) throw gone();
      const others = await tx.list.findMany({
        where: { boardId: board.id, id: { not: list.id } },
        orderBy: { position: "asc" },
      });
      const ordered = insertAt(others, list, index(change.index));
      for (const [position, item] of ordered.entries()) {
        if (item.position === position) continue;
        await tx.list.update({ where: { id: item.id }, data: { position } });
      }
      return { type: "moveList", id: list.id, index: change.index };
    }

    case "deleteList": {
      const list = await tx.list.findFirst({
        where: listWhere(change.id),
        select: { id: true, _count: { select: { cards: true } } },
      });
      if (!list) throw gone();
      if (list._count.cards > index(change.cardCount)) {
        throw new BoardError(
          "That list has new cards you hadn't seen, so it wasn't deleted. Check them and try again.",
        );
      }
      tell(await peopleNotified(tx, { card: { listId: list.id } }));
      await tx.list.delete({ where: { id: list.id } });
      return { type: "deleteList", id: list.id, cardCount: change.cardCount };
    }

    case "addCard": {
      const list = await tx.list.findFirst({ where: listWhere(change.listId) });
      if (!list) throw gone();
      const last = await tx.card.aggregate({
        where: { listId: list.id },
        _max: { position: true },
      });
      const data = {
        id: id(change.id),
        title: text(change.title, MAX_CARD_TITLE),
        listId: list.id,
        ...(change.dueDate ? { dueDate: dueDate(change.dueDate) ?? undefined } : {}),
      };
      await tx.card.create({ data: { ...data, position: (last._max.position ?? -1) + 1 } });
      return { type: "addCard", ...data };
    }

    case "updateCard": {
      const data: Partial<Omit<CardFields, "id">> = {};
      if (change.title !== undefined) data.title = text(change.title, MAX_CARD_TITLE);
      if (change.description !== undefined) data.description = description(change.description);
      if (change.dueDate !== undefined) data.dueDate = dueDate(change.dueDate);
      if (change.repeat !== undefined) data.repeat = repeat(change.repeat);
      if (!Object.keys(data).length) throw invalid();
      const card = await tx.card.findFirst({ where: cardWhere(change.id) });
      if (!card) throw gone();
      const due = data.dueDate === undefined ? card.dueDate : data.dueDate;
      // Without a date there's nothing to count from.
      if (!due && (data.repeat || card.repeat)) data.repeat = null;
      await tx.card.update({
        where: { id: card.id },
        data: {
          ...data,
          ...(data.dueDate || data.repeat ? { repeatDay: Number(due?.slice(8)) || null } : {}),
          ...(data.repeat ? { repeatListId: card.listId } : {}),
        },
      });
      return { type: "updateCard", id: card.id, ...data };
    }

    case "assignCard":
    case "unassignCard": {
      const card = await tx.card.findFirst({ where: cardWhere(change.id) });
      if (!card) throw gone();
      const personId = change.personId;
      if (typeof personId !== "string") throw invalid();
      const saved = { type: change.type, id: card.id, personId };
      if (change.type === "unassignCard") {
        await tx.cardAssignee.deleteMany({ where: { cardId: card.id, userId: personId } });
        const { count } = await tx.notification.deleteMany({
          where: { type: "assigned", cardId: card.id, userId: personId },
        });
        if (count) tell([personId]);
        return saved;
      }
      if (!(await tx.board.findFirst({ where: { id: board.id, ...visibleTo(personId) } }))) {
        throw new BoardError("That person isn't on this board, so the card wasn't assigned.");
      }
      const both = { cardId: card.id, userId: personId };
      if (await tx.cardAssignee.findUnique({ where: { cardId_userId: both } })) return saved;
      await tx.cardAssignee.create({ data: both });
      tell(
        await addNotifications(tx, [personId], {
          type: "assigned",
          actorId: userId,
          boardId: board.id,
          cardId: card.id,
        }),
      );
      return saved;
    }

    case "moveCard": {
      const card = await tx.card.findFirst({ where: cardWhere(change.id) });
      const list = await tx.list.findFirst({ where: listWhere(change.listId) });
      if (!card || !list) throw gone();
      const others = await tx.card.findMany({
        where: { listId: list.id, id: { not: card.id } },
        orderBy: { position: "asc" },
      });
      const ordered = insertAt(others, card, index(change.index));
      for (const [position, item] of ordered.entries()) {
        if (item.position === position && item.listId === list.id) continue;
        await tx.card.update({
          where: { id: item.id },
          data: { position, listId: list.id },
        });
      }
      return { type: "moveCard", id: card.id, listId: list.id, index: change.index };
    }

    case "deleteCard":
      tell(await peopleNotified(tx, { card: cardWhere(change.id) }));
      mustMatch(await tx.card.deleteMany({ where: cardWhere(change.id) }));
      return { type: "deleteCard", id: change.id };

    default:
      throw invalid();
  }
}
