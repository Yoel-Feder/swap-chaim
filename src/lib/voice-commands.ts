import type { List } from "@/lib/board-model";
import { splitDate } from "@/lib/spoken-dates";

// Turns what someone said into something to do on the board.

export type Command =
  | { type: "addCard"; title: string; list: List; dueDate?: string }
  | { type: "addList"; title: string }
  | { type: "moveCard"; id: string; title: string; list: List }
  | { type: "setDate"; id: string; title: string; dueDate: string }
  | { type: "openCard"; id: string; title: string };

const LINKS = new Set(["to", "into", "in", "on", "onto", "under"]);
/** Words that sound like the "to" and "do" of "To do". */
const SOUNDS_LIKE: Record<string, string> = { "2": "to", two: "to", too: "to", due: "do" };

/** Leaves out case, spaces and punctuation, so "to do", "To-do" and "todo" are the same. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .map((word) => SOUNDS_LIKE[word] ?? word)
    .join("");

function findList(lists: List[], said: string) {
  const names = [
    said,
    said.replace(/^(the|my) /i, ""),
    said.replace(/ (list|column)$/i, ""),
    said.replace(/^(the|my) /i, "").replace(/ (list|column)$/i, ""),
  ].map(plain);
  return lists.find((list) => plain(list.title) && names.includes(plain(list.title)));
}

/** Splits "milk to To do" into "milk" and the list. */
function splitList(lists: List[], said: string) {
  const words = said.split(" ");
  for (let i = 1; i < words.length - 1; i++) {
    const list = LINKS.has(words[i].toLowerCase()) && findList(lists, words.slice(i + 1).join(" "));
    if (list) return { rest: words.slice(0, i).join(" "), list };
  }
  // Two "to"s in a row are often heard as one.
  for (let i = 1; i < words.length; i++) {
    const list = findList(lists, words.slice(i).join(" "));
    if (list) return { rest: words.slice(0, i).join(" "), list };
  }
  return null;
}

function findCard(lists: List[], said: string) {
  const cards = lists.flatMap((list) => list.cards);
  const name = plain(said.replace(/^(the|my) /i, "").replace(/ card$/i, ""));
  if (!name) return null;
  const exact = cards.filter((card) => plain(card.title) === name);
  const found = exact.length ? exact : cards.filter((card) => plain(card.title).includes(name));
  // With several, it could be any of them.
  return found.length === 1 ? found[0] : null;
}

/** Several commands can be said at once, with "then" between them. */
export function parseCommands(said: string, lists: List[], today: string): Command[] | string {
  const commands: Command[] = [];
  for (const part of said.split(/,? (?:and )?then /i)) {
    const command = parseCommand(part, lists, today);
    // All or nothing, so half a sentence is never carried out.
    if (typeof command === "string") return command;
    commands.push(command);
  }
  return commands;
}

/** A day can come before or after the list: "milk on Friday to To do", "milk to To do on Friday". */
function parseNewCard(rest: string, lists: List[], today: string): Command | string {
  let dueDate: string | undefined;
  let found = splitList(lists, rest);
  let title = found?.rest ?? rest;
  const dated = splitDate(title, today) ?? (found ? null : splitDate(rest, today));
  if (dated?.rest) {
    dueDate = dated.day;
    title = dated.rest;
    if (!found) {
      found = splitList(lists, title);
      title = found?.rest ?? title;
    }
  }
  if (!found) {
    const named = / to (.+)$/i.exec(title);
    if (named) return `There's no list called “${named[1]}”.`;
    if (!lists.length) return "Add a list first.";
  }
  return { type: "addCard", title: capitalize(title), list: found?.list ?? lists[0], ...(dueDate && { dueDate }) };
}

/** Returns a message if it isn't clear what to do. */
export function parseCommand(said: string, lists: List[], today: string): Command | string {
  const text = said.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ").replace(/^please /i, "");
  // "Milk is due on Friday", or "set milk to Friday".
  const dated = splitDate(text, today);
  const about = dated && /^(?:(?:set|make|schedule) (.+?)(?: to| to be| for| as)?|(.+?) is)(?: due)?$/i.exec(dated.rest);
  if (dated && about) {
    const name = about[1] ?? about[2];
    const card = findCard(lists, name);
    if (!card) return `I couldn't tell which card “${name}” is.`;
    return { type: "setDate", id: card.id, title: card.title, dueDate: dated.day };
  }
  const [, verb = "", rest = ""] = /^(\S+) (.+)$/.exec(text) ?? [];
  switch (verb.toLowerCase()) {
    case "add":
    case "create":
    case "put": {
      const newList = /^(?:a |new |a new )?list (?:called |named )?(.+)$/i.exec(rest);
      if (newList) return { type: "addList", title: capitalize(newList[1]) };
      return parseNewCard(rest, lists, today);
    }
    case "move": {
      const found = splitList(lists, rest);
      if (!found) return "Say which list to move it to, such as “move milk to Done”.";
      const card = findCard(lists, found.rest);
      if (!card) return `I couldn't tell which card “${found.rest}” is.`;
      return { type: "moveCard", id: card.id, title: card.title, list: found.list };
    }
    case "open":
    case "show": {
      const card = findCard(lists, rest);
      return card
        ? { type: "openCard", id: card.id, title: card.title }
        : `I couldn't tell which card “${rest}” is.`;
    }
    default:
      return `I don't know how to “${text}”. Start with add, move, set or open.`;
  }
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
