import "server-only";
import { id, invalid, requireRole, requireUserId } from "@/lib/boards";
import { MAX_MESSAGE, REACTIONS, splitMentions, type Chat, type Reaction } from "@/lib/chat-model";
import { db } from "@/lib/db";
import { publishChat, tellPeople } from "@/lib/live";
import { addNotifications } from "@/lib/notify";

// Each board has one chat. Everyone on the board can read it. The owner and editors
// can write in it, as with comments.

const MAX_SHOWN = 200;

async function countUnread(boardId: string, userId: string) {
  const read = await db.chatRead.findUnique({ where: { boardId_userId: { boardId, userId } } });
  return db.chatMessage.count({
    where: { boardId, authorId: { not: userId }, createdAt: { gt: read?.readAt ?? new Date(0) } },
  });
}

export async function getUnreadMessages(boardId: string) {
  const userId = await requireUserId();
  return countUnread(await requireRole(db, boardId, userId, "viewer"), userId);
}

export async function getChat(boardId: string): Promise<Chat> {
  const userId = await requireUserId();
  const board = await requireRole(db, boardId, userId, "viewer");
  const [messages, unread] = await Promise.all([
    db.chatMessage.findMany({
      where: { boardId: board },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_SHOWN,
      include: {
        author: { select: { name: true } },
        reactions: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { emoji: true, userId: true, user: { select: { name: true } } },
        },
      },
    }),
    countUnread(board, userId),
  ]);
  return {
    unread,
    messages: messages.reverse().map((message) => ({
      id: message.id,
      text: message.text,
      author: message.author.name,
      isYours: message.authorId === userId,
      createdAt: message.createdAt.toISOString(),
      reactions: groupReactions(message.reactions, userId),
    })),
  };
}

/** In the order each emoji was first used. */
function groupReactions(
  rows: { emoji: string; userId: string; user: { name: string } }[],
  you: string,
) {
  const groups = new Map<string, Reaction>();
  for (const { emoji, userId, user } of rows) {
    const group = groups.get(emoji) ?? { emoji, names: [], isYours: false };
    group.names.push(user.name);
    if (userId === you) group.isYours = true;
    groups.set(emoji, group);
  }
  return [...groups.values()];
}

/** Adds your reaction to a message, or takes it back. */
export async function react(boardId: string, messageId: string, emoji: string, on: boolean) {
  const userId = await requireUserId();
  if (!(REACTIONS as readonly unknown[]).includes(emoji)) throw invalid();
  await db.$transaction(async (tx) => {
    const board = await requireRole(tx, boardId, userId, "editor");
    const message = await tx.chatMessage.findFirst({ where: { id: id(messageId), boardId: board } });
    if (!message) throw invalid();
    const both = { messageId: message.id, userId, emoji };
    // Asking twice for the same thing changes nothing.
    await tx.chatReaction.deleteMany({ where: both });
    if (on) await tx.chatReaction.create({ data: both });
  });
  publishChat(boardId, userId);
}

/** Saves a message and notifies the people it mentions. */
export async function sendMessage(boardId: string, text: string) {
  const userId = await requireUserId();
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!trimmed || trimmed.length > MAX_MESSAGE) throw invalid();
  const told = await db.$transaction(async (tx) => {
    const board = await requireRole(tx, boardId, userId, "editor");
    const message = await tx.chatMessage.create({
      data: { boardId: board, authorId: userId, text: trimmed },
    });
    const people = await tx.user.findMany({
      where: {
        OR: [{ boards: { some: { id: board } } }, { memberships: { some: { boardId: board } } }],
      },
      select: { id: true, name: true },
    });
    const names = splitMentions(trimmed, people.map((person) => person.name)).map((part) => part.name);
    const mentioned = people.filter((person) => names.includes(person.name));
    return addNotifications(tx, mentioned.map((person) => person.id), {
      type: "mention",
      actorId: userId,
      boardId: board,
      messageId: message.id,
    });
  });
  publishChat(boardId, userId);
  tellPeople(told);
}

/** Marks everything up to this message as read, and what the bell said about it. */
export async function readChat(boardId: string, messageId: string) {
  const userId = await requireUserId();
  const board = await requireRole(db, boardId, userId, "viewer");
  const message = await db.chatMessage.findFirst({ where: { id: id(messageId), boardId: board } });
  if (!message) throw invalid();
  const readAt = message.createdAt;
  const both = { boardId: board, userId };
  await db.chatRead.upsert({
    where: { boardId_userId: both },
    create: { ...both, readAt },
    update: { readAt },
  });
  const { count } = await db.notification.updateMany({
    where: { userId, type: "mention", readAt: null, message: { boardId: board, createdAt: { lte: readAt } } },
    data: { readAt: new Date() },
  });
  if (count) tellPeople([userId]);
}
