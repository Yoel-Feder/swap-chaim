import assert from "node:assert/strict";
import { test } from "node:test";
import type { Card, List } from "@/lib/board-model";
import { parseCommand } from "@/lib/voice-commands";

const card = (id: string, title: string) => ({ id, title }) as Card;
const lists: List[] = [
  { id: "todo", title: "To do", cards: [card("milk", "Buy milk"), card("bread", "Buy bread")] },
  { id: "doing", title: "Doing", cards: [] },
  { id: "done", title: "Done", cards: [] },
];
const said = (text: string) => {
  const result = parseCommand(text, lists);
  if (typeof result === "string") return "?";
  if (result.type === "addCard") return `add ${result.title} > ${result.list.id}`;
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
};
for (const [text, expected] of Object.entries(cases)) {
  test(`voice: “${text}”`, () => assert.equal(said(text), expected));
}
