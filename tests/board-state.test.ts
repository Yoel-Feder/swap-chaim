import assert from "node:assert/strict";
import { test } from "node:test";
import {
  boardReducer,
  isBehind,
  isDeletedByWaiting,
  onScreen,
  startState,
  type BoardAction,
  type BoardState,
} from "@/app/boards/[id]/board-state";
import type { Board, BoardEvent, Card, Change } from "@/lib/board-model";

const card = (id: string): Card => ({
  id,
  title: id,
  description: "",
  dueDate: null,
  repeat: null,
  assignees: [],
  commentCount: 0,
});
const makeBoard = (version: number, todo: string, done = ""): Board => ({
  id: "board",
  title: "Board",
  color: "sky",
  version,
  role: "editor",
  lists: [
    { id: "todo", title: "To do", cards: [...todo].map(card) },
    { id: "done", title: "Done", cards: [...done].map(card) },
  ],
});
const event = (version: number, change: Change): BoardAction => ({
  type: "event",
  event: { type: "change", version, by: "dana", change },
});
const move = (id: string, listId: string, index: number): Change => ({ type: "moveCard", id, listId, index });
const run = (state: BoardState, ...actions: BoardAction[]) => actions.reduce(boardReducer, state);
const order = (state: BoardState) =>
  onScreen(state).lists.map((list) => list.cards.map((c) => c.id).join("")).join("|");

test("other people's changes show up in order, however they arrive", () => {
  const first = event(2, move("a", "done", 0));
  const second = event(3, move("a", "done", 1));
  const start = startState(makeBoard(1, "ab", "c"));
  assert.equal(order(run(start, first, second)), "b|ca");
  const early = run(start, second);
  assert.equal(order(early), "ab|c");
  assert.ok(isBehind(early));
  const both = run(early, first);
  assert.equal(order(both), "b|ca");
  assert.ok(!isBehind(both));
});

test("the same event twice counts once", () => {
  const add = event(2, { type: "addCard", id: "x", listId: "todo", title: "x" });
  const moved = event(3, move("x", "done", 0));
  assert.equal(order(run(startState(makeBoard(1, "a")), add, moved, add)), "a|x");
});

test("an older board from the server never replaces a newer one", () => {
  const state = run(startState(makeBoard(1, "ab")), event(2, { type: "deleteCard", id: "a" }));
  assert.equal(order(run(state, { type: "sync", board: makeBoard(1, "ab") })), "b|");
  assert.equal(order(run(state, { type: "sync", board: makeBoard(5, "z") })), "z|");
});

test("your own save doesn't undo a later move by someone else", () => {
  const change = move("a", "done", 0);
  const state = run(
    startState(makeBoard(1, "ab")),
    { type: "start", key: 0, change },
    event(2, change),
    event(3, move("a", "todo", 1)),
    { type: "finish", key: 0, version: 2, by: "" },
  );
  assert.equal(order(state), "ba|");
  assert.equal(state.pending.length, 0);
});

test("your own change stays on screen while a missing one is loaded", () => {
  const state = run(
    startState(makeBoard(1, "ab")),
    { type: "start", key: 0, change: move("a", "done", 0) },
    { type: "finish", key: 0, version: 3, by: "" },
  );
  assert.equal(order(state), "b|a");
  assert.ok(isBehind(state));
  const loaded = run(state, { type: "sync", board: makeBoard(3, "bx", "a") });
  assert.equal(order(loaded), "bx|a");
  assert.equal(loaded.pending.length, 0);
});

test("a change that wasn't saved drops out", () => {
  const state = run(
    startState(makeBoard(1, "ab")),
    { type: "start", key: 0, change: { type: "deleteCard", id: "a" } },
    { type: "finish", key: 0, version: null, by: "" },
  );
  assert.equal(order(state), "ab|");
});

test("changes to people have to be loaded", () => {
  const people: BoardEvent = { type: "people", version: 2, by: "dana" };
  const state = run(startState(makeBoard(1, "a")), { type: "event", event: people }, event(3, move("a", "done", 0)));
  assert.ok(isBehind(state));
  const loaded = run(state, { type: "sync", board: makeBoard(2, "a") });
  assert.equal(order(loaded), "|a");
  assert.ok(!isBehind(loaded));
});

test("nothing moves during a drag, and everything catches up after it", () => {
  const held = run(
    startState(makeBoard(1, "ab")),
    { type: "hold", held: true },
    event(2, move("b", "done", 0)),
    event(3, { type: "deleteCard", id: "a" }),
  );
  assert.equal(order(held), "ab|");
  assert.ok(!isBehind(held));
  assert.ok(isDeletedByWaiting(held, "a"));
  assert.ok(!isDeletedByWaiting(held, "b"));
  assert.equal(order(run(held, { type: "hold", held: false })), "|b");
});

test("deleting a list ends a drag of a card in it", () => {
  const held = run(
    startState(makeBoard(1, "a")),
    { type: "hold", held: true },
    event(2, { type: "deleteList", id: "todo", cardCount: 1 }),
  );
  assert.ok(isDeletedByWaiting(held, "a"));
});

test("editing one field keeps someone else's edit to another", () => {
  const state = run(
    startState(makeBoard(1, "a")),
    { type: "start", key: 0, change: { type: "updateCard", id: "a", title: "Mine" } },
    event(2, { type: "updateCard", id: "a", description: "Theirs", dueDate: "2027-01-05" }),
  );
  const [edited] = onScreen(state).lists[0].cards;
  assert.deepEqual([edited.title, edited.description, edited.dueDate], ["Mine", "Theirs", "2027-01-05"]);
});
