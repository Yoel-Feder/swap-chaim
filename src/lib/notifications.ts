import "server-only";
import type { BoardColor } from "@/lib/board-model";
import { id, invalid, requireUserId, sharedRole, visibleTo } from "@/lib/boards";
import { db } from "@/lib/db";
import { tellPeople } from "@/lib/live";
import type { Notice, Notices, NotificationType } from "@/lib/notification-model";

// Reading notifications and marking them read, always for whoever is logged in.

const MAX_UNREAD = 200;
const MAX_READ = 60;
const MAX_EXCERPT = 140;

/** Leaves out anything about a board they can't open, except being asked in or put out. */
const visible = (userId: string) => ({
  userId,
  OR: [{ type: { in: ["invite", "removed"] } }, { board: visibleTo(userId) }],
});

/** Counts rows as the panel shows them, so comments on one card count once. */
async function countUnread(userId: string) {
  const unread = { ...visible(userId), readAt: null };
  const [others, cards] = await Promise.all([
    db.notification.count({ where: { ...unread, type: { not: "comment" } } }),
    db.notification.groupBy({ by: ["cardId"], where: { ...unread, type: "comment" } }),
  ]);
  return others + cards.length;
}

export async function getUnreadCount() {
  return countUnread(await requireUserId());
}

export async function getNotices(): Promise<Notices> {
  const userId = await requireUserId();
  const load = (readAt: null | { not: null }, take: number) =>
    db.notification.findMany({
      where: { ...visible(userId), readAt },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      include: {
        actor: { select: { name: true, email: true } },
        board: { select: { id: true, title: true, color: true } },
        card: { select: { id: true, title: true } },
        comment: { select: { text: true } },
        message: { select: { text: true } },
      },
    });
  const [count, unread, read] = await Promise.all([
    countUnread(userId),
    load(null, MAX_UNREAD),
    load({ not: null }, MAX_READ),
  ]);

  const rows = [...unread, ...read].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const notices = new Map<string, Notice>();
  for (const row of rows) {
    // An invitation comes from someone they may not know, so it says exactly who.
    const actor = row.type === "invite" ? row.actor.email : row.actor.name;
    // Comments read together stay together.
    const key =
      row.type === "comment" ? `${row.cardId} ${row.readAt?.getTime() ?? "unread"}` : row.id;
    const said = row.comment ?? row.message;
    const group = notices.get(key);
    if (group) {
      if (!group.actors.includes(actor)) group.actors.push(actor);
      continue;
    }
    notices.set(key, {
      id: row.id,
      type: row.type as NotificationType,
      unread: row.readAt === null,
      createdAt: row.createdAt.toISOString(),
      actors: [actor],
      board: {
        id: row.board.id,
        title: row.boardTitle ?? row.board.title,
        color: row.board.color as BoardColor,
      },
      card: row.card,
      excerpt: said && shorten(said.text),
      role: row.role === null ? null : sharedRole(row.role),
      inviteId: row.inviteId,
    });
  }
  return { unread: count, notices: [...notices.values()] };
}

function shorten(text: string) {
  const letters = Array.from(text.replace(/\s+/g, " "));
  return letters.length > MAX_EXCERPT ? `${letters.slice(0, MAX_EXCERPT).join("").trimEnd()}…` : letters.join("");
}

export type Read =
  | { noticeId: string }
  | { cardId: string }
  /** Everything up to the newest one they've seen, as an ISO time. */
  | { upTo: string };

function which(read: Read) {
  if ("noticeId" in read) return { id: id(read.noticeId) };
  if ("cardId" in read) return { cardId: id(read.cardId) };
  const upTo = new Date(typeof read.upTo === "string" ? read.upTo : NaN);
  if (Number.isNaN(upTo.getTime())) throw invalid();
  return { createdAt: { lte: upTo } };
}

/** An invitation stays unread until it's answered, which deletes it. */
export async function markRead(read: Read) {
  const userId = await requireUserId();
  if (typeof read !== "object" || read === null) throw invalid();
  const { count } = await db.notification.updateMany({
    where: { ...which(read), userId, readAt: null, type: { not: "invite" } },
    data: { readAt: new Date() },
  });
  if (count) tellPeople([userId]);
}
