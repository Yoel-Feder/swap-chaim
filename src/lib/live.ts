import type { Prisma } from "@/generated/prisma/client";
import type { BoardEvent } from "@/lib/board-model";

// The link between saving a change and the WebSocket server in live-server.ts. They
// run in one process but are loaded separately, so they meet on globalThis. To run
// several servers, `publish` is the one place that would have to reach the others.

export type Publish = (boardId: string, event: BoardEvent) => void;

/** Tells people, wherever they are in the app, that their notifications changed. */
export type TellPeople = (userIds: Iterable<string>) => void;

/** Tells everyone looking at a board that its chat has something new, written by `by`. */
export type PublishChat = (boardId: string, by: string) => void;

const shared = globalThis as unknown as {
  lineupPublish?: Publish;
  lineupTellPeople?: TellPeople;
  lineupPublishChat?: PublishChat;
};

/** Sends an event to everyone looking at the board. Call it once the change is committed. */
export function publish(boardId: string, event: BoardEvent) {
  try {
    shared.lineupPublish?.(boardId, event);
  } catch (error) {
    // The change is already saved, so this mustn't make it look like it failed.
    console.error("Couldn't send a live update:", error);
  }
}

/** Call it once the change is committed. */
export function tellPeople(userIds: Iterable<string>) {
  try {
    shared.lineupTellPeople?.(userIds);
  } catch (error) {
    console.error("Couldn't send a live update:", error);
  }
}

/** Call it once the message is saved. */
export function publishChat(boardId: string, by: string) {
  try {
    shared.lineupPublishChat?.(boardId, by);
  } catch (error) {
    console.error("Couldn't send a live update:", error);
  }
}

export function setPublishChat(publish: PublishChat | undefined) {
  shared.lineupPublishChat = publish;
}

export function setTellPeople(tell: TellPeople | undefined) {
  shared.lineupTellPeople = tell;
}

export function setPublisher(publisher: Publish | undefined) {
  shared.lineupPublish = publisher;
}

/** Counts a change to the board. Call it in the same transaction as the change. */
export async function nextVersion(tx: Prisma.TransactionClient, boardId: string) {
  const { version } = await tx.board.update({
    where: { id: boardId },
    data: { version: { increment: 1 } },
    select: { version: true },
  });
  return version;
}
