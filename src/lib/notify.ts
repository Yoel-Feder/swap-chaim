import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { NotificationType } from "@/lib/notification-model";

// Writing notifications. Everything here runs in the transaction of the change it's
// about, so a change that fails never notifies anyone. Tell the people it returns
// with `tellPeople` once that's committed. Reading them is in notifications.ts.

const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

type About = {
  type: NotificationType;
  actorId: string;
  boardId: string;
  cardId?: string;
  commentId?: string;
  inviteId?: string;
  messageId?: string;
  role?: string;
  boardTitle?: string;
};

/** Notifies everyone in `people` except whoever did it. Returns who was notified. */
export async function addNotifications(
  tx: Prisma.TransactionClient,
  people: string[],
  about: About,
) {
  const userIds = [...new Set(people)].filter((person) => person !== about.actorId);
  if (!userIds.length) return [];
  await tx.notification.deleteMany({
    where: {
      userId: { in: userIds },
      type: { not: "invite" },
      createdAt: { lt: new Date(Date.now() - KEEP_MS) },
    },
  });
  await tx.notification.createMany({ data: userIds.map((userId) => ({ ...about, userId })) });
  return userIds;
}

/** Who has these notifications. Ask before deleting what they're about, which deletes them. */
export async function peopleNotified(
  tx: Prisma.TransactionClient,
  where: Prisma.NotificationWhereInput,
) {
  const found = await tx.notification.findMany({
    where,
    distinct: ["userId"],
    select: { userId: true },
  });
  return found.map((notification) => notification.userId);
}
