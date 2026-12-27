import assert from "node:assert/strict";
import { test } from "node:test";
import type { Card, List } from "@/lib/board-model";
import { parseCommands, type Command } from "@/lib/voice-commands";

const card = (id: string, title: string) => ({ id, title }) as Card;
const lists: List[] = [
  { id: "todo", title: "To do", cards: [card("milk", "Buy milk"), card("bread", "Buy bread")] },
  { id: "doing", title: "Doing", cards: [] },
  { id: "done", title: "Done", cards: [] },
];
const said = (text: string) => {
  // A Sunday.
  const results = parseCommands(text, lists, "2026-12-27");
  return typeof results === "string" ? "?" : results.map(show).join(", ");
};
const show = (result: Command) => {
  if (result.type === "addCard") return `add ${result.title} > ${result.list.id}${result.dueDate ? ` ${result.dueDate}` : ""}`;
  if (result.type === "setDate") return `due ${result.id} ${result.dueDate}`;
  if (result.type === "moveCard") return `move ${result.id} > ${result.list.id}`;
  return `${result.type} ${result.type === "openCard" ? result.id : result.title}`;
};

const cases = {
  "add milk to To Do": "add Milk > todo",
  "Add milk to to-do.": "add Milk > todo",
  "add milk to do": "add Milk > todo",
  "add milk to 2 do": "add Milk > todo",
  "add go to the bank to the doing list": "add Go to the bank > doing",
  "add milk": "add Milk > todo",
  "add milk to groceries": "?",
  "add a list called Groceries": "addList Groceries",
  "move milk to done": "move milk > done",
  "move buy bread into doing": "move bread > doing",
  "move buy to done": "?",
  "open milk": "openCard milk",
  "sing a song": "?",
  "": "?",
  "add dentist to to do tomorrow": "add Dentist > todo 2026-12-28",
  "add dentist on Friday to doing": "add Dentist > doing 2027-01-01",
  "add call mom on Sunday": "add Call mom > todo 2027-01-03",
  "add taxes to to do on January 5th": "add Taxes > todo 2027-01-05",
  "add party December 1st": "add Party > todo 2027-12-01",
  "add party in two weeks": "add Party > todo 2027-01-10",
  "add rent on the 31st": "add Rent > todo 2026-12-31",
  "add trip on February 30th": "add Trip on February 30th > todo",
  "add plan Sunday roast": "add Plan Sunday roast > todo",
  "add tomorrow": "add Tomorrow > todo",
  "milk is due on Friday": "due milk 2027-01-01",
  "set buy bread to the day after tomorrow": "due bread 2026-12-29",
  "add eggs to to do then move milk to done": "add Eggs > todo, move milk > done",
  "add eggs to to do and then sing": "?",
};
for (const [text, expected] of Object.entries(cases)) {
  test(`voice: “${text}”`, () => assert.equal(said(text), expected));
}
