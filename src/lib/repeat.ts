import type { Repeat } from "@/lib/board-model";
import { latestDue } from "@/lib/dates";
import { db } from "@/lib/db";
import { nextVersion, publish } from "@/lib/live";

// Brings repeating cards back. Nobody is logged in for this: it runs by itself.

const CHECK_MS = 60_000;

function localToday() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Puts every card whose next day has come back in its list, due on that day. */
export async function bringBackCards(today = localToday()) {
  const cards = await db.card.findMany({
    where: { repeat: { not: null }, dueDate: { lt: today } },
    select: { id: true },
  });
  for (const { id } of cards) {
    const saved = await db.$transaction(async (tx) => {
      // Read again, as someone may have changed it meanwhile.
      const card = await tx.card.findUnique({ where: { id }, include: { list: true } });
      if (!card?.repeat || !card.dueDate) return null;
      const dayOfMonth = card.repeatDay ?? Number(card.dueDate.slice(8));
      const dueDate = latestDue(card.dueDate, card.repeat as Repeat, dayOfMonth, today);
      if (dueDate === card.dueDate) return null;
      const listId = card.repeatListId ?? card.listId;
      const last = await tx.card.aggregate({ where: { listId }, _max: { position: true } });
      const position = (last._max.position ?? -1) + 1;
      await tx.card.update({ where: { id }, data: { dueDate, listId, position } });
      const { boardId } = card.list;
      return { boardId, listId, dueDate, version: await nextVersion(tx, boardId) };
    });
    if (!saved) continue;
    const { boardId, listId, dueDate, version } = saved;
    const change = { type: "repeatCard" as const, id, listId, dueDate };
    publish(boardId, { type: "change", version, by: "", change });
  }
}

export function startRepeating() {
  const shared = globalThis as unknown as { lineupRepeat?: ReturnType<typeof setInterval> };
  const check = () =>
    bringBackCards().catch((error) => console.error("Couldn't bring back repeating cards:", error));
  // Loading this again in development replaces the old timer.
  clearInterval(shared.lineupRepeat);
  shared.lineupRepeat = setInterval(check, CHECK_MS);
  void check();
}
