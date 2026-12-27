import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChange, type Board, type Card, type Change } from "@/lib/board-model";

const card = (id: string): Card => ({
  id,
  title: id,
  description: "",
  dueDate: null,
  repeat: null,
  assignees: id === "b" ? ["dana"] : [],
  commentCount: 0,
});

const board: Board = {
  id: "board",
  title: "Board",
  color: "sky",
  version: 1,
  role: "owner",
  lists: [
    { id: "todo", title: "To do", cards: [card("a"), card("b"), card("c")] },
    { id: "done", title: "Done", cards: [card("d")] },
    { id: "empty", title: "Empty", cards: [] },
  ],
};

const order = (b: Board) => b.lists.map((list) => list.cards.map((c) => c.id).join(""));

const cases: [name: string, change: Change, expected: string[]][] = [
  ["adds a card at the end", { type: "addCard", id: "x", listId: "todo", title: "x" }, ["abcx", "d", ""]],
  ["deletes a card", { type: "deleteCard", id: "b" }, ["ac", "d", ""]],
  ["moves a card down", { type: "moveCard", id: "a", listId: "todo", index: 2 }, ["bca", "d", ""]],
  ["moves a card up", { type: "moveCard", id: "c", listId: "todo", index: 0 }, ["cab", "d", ""]],
  ["moves a card to another list", { type: "moveCard", id: "b", listId: "done", index: 0 }, ["ac", "bd", ""]],
  ["moves a card to an empty list", { type: "moveCard", id: "a", listId: "empty", index: 0 }, ["bc", "d", "a"]],
  ["ignores a move to a missing list", { type: "moveCard", id: "a", listId: "gone", index: 0 }, ["abc", "d", ""]],
];

for (const [name, change, expected] of cases) {
  test(name, () => {
    const once = applyChange(board, change);
    assert.deepEqual(order(once), expected);
    // useBoard can replay a change over data that already includes it.
    assert.deepEqual(applyChange(once, change), once);
  });
}

test("edits only the chosen card", () => {
  const edited = { id: "b", title: "New", description: "Notes", dueDate: "2027-01-02" };
  const after = applyChange(board, { type: "updateCard", ...edited });
  assert.deepEqual(after.lists[0].cards, [card("a"), { ...card("b"), ...edited }, card("c")]);
});

test("assigns and unassigns one person at a time", () => {
  const people = (b: Board) => b.lists[0].cards[1].assignees;
  const assign: Change = { type: "assignCard", id: "b", personId: "sam" };
  const both = applyChange(board, assign);
  assert.deepEqual(people(both), ["dana", "sam"]);
  assert.deepEqual(people(applyChange(both, assign)), ["dana", "sam"]);
  const unassign: Change = { type: "unassignCard", id: "b", personId: "dana" };
  assert.deepEqual(people(applyChange(both, unassign)), ["sam"]);
});
