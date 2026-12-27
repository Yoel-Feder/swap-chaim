import type { Board, BoardEvent } from "@/lib/board-model";

/** The card or list to mark after an event. `board` is the board just before it. */
export function placeOf(board: Board, event: BoardEvent): string | null {
  if (event.type === "comments") return event.cardId;
  if (event.type === "people") return null;
  const { change } = event;
  switch (change.type) {
    case "updateBoard":
    case "deleteList":
      return null;
    case "deleteCard":
      return board.lists.find((l) => l.cards.some((card) => card.id === change.id))?.id ?? null;
    default:
      return change.id;
  }
}

/** Says what happened, for screen readers. `board` is the board just before it. */
export function describeEvent(board: Board, event: BoardEvent, name: string): string | null {
  const list = (id: string) => `list “${board.lists.find((l) => l.id === id)?.title ?? ""}”`;
  const card = (id: string) =>
    `“${board.lists.flatMap((l) => l.cards).find((c) => c.id === id)?.title ?? "a card"}”`;
  if (event.type === "people") return null;
  if (event.type === "comments") return `${name} changed the comments on ${card(event.cardId)}.`;
  const { change } = event;
  switch (change.type) {
    case "updateBoard":
      return `${name} changed the board's name or color.`;
    case "addList":
      return `${name} added list “${change.title}”.`;
    case "renameList":
      return `${name} renamed ${list(change.id)} to “${change.title}”.`;
    case "moveList":
      return `${name} moved ${list(change.id)}.`;
    case "deleteList":
      return `${name} deleted ${list(change.id)}.`;
    case "addCard":
      return `${name} added “${change.title}” to ${list(change.listId)}.`;
    case "updateCard":
      return `${name} edited ${card(change.id)}.`;
    case "assignCard":
    case "unassignCard":
      return `${name} changed who ${card(change.id)} is assigned to.`;
    case "moveCard":
      return `${name} moved ${card(change.id)} to ${list(change.listId)}.`;
    case "repeatCard":
      return `${card(change.id)} came back to ${list(change.listId)}.`;
    case "deleteCard":
      return `${name} deleted ${card(change.id)}.`;
  }
}

/** One change is described. Several at once are only counted. */
export function summarize(news: { text: string; name: string }[]) {
  if (news.length === 1) return news[0].text;
  const names = new Intl.ListFormat("en-US").format(new Set(news.map((item) => item.name)));
  return `${news.length} changes by ${names}.`;
}
