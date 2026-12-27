// Saves cards to a temporary database and reads them back.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, mock, test } from "node:test";
import type { Change } from "@/lib/board-model";

// Set before anything opens the database, so the real one is never touched.
const folder = mkdtempSync(join(tmpdir(), "lineup-test-"));
process.env.DATABASE_URL = `file:${join(folder, "test.db").replaceAll("\\", "/")}`;
process.env.BETTER_AUTH_SECRET = "only-for-tests-only-for-tests-only-for-tests";
process.env.BETTER_AUTH_URL = "http://localhost:3000";

let requestHeaders = new Headers();
mock.module("next/headers", { namedExports: { headers: async () => requestHeaders } });

let boards: typeof import("@/lib/boards");
let auth: typeof import("@/lib/auth").auth;
let db: typeof import("@/lib/db").db;
let owner: Headers;
let stranger: Headers;
let boardId: string;
let todo: string;
let doing: string;

async function signUp(name: string) {
  const { headers } = await auth.api.signUpEmail({
    body: { name, email: `${name}@example.com`, password: `${name}-test-password` },
    returnHeaders: true,
  });
  const cookies = headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
  return new Headers({ cookie: cookies.join("; ") });
}

const cardId = (letter: string) => letter.repeat(24);
const save = (change: Change) => boards.saveChange(boardId, change);
const move = (letter: string, listId: string, index: number) =>
  save({ type: "moveCard", id: cardId(letter), listId, index });

async function load() {
  const board = await boards.getBoard(boardId);
  assert.ok(board);
  return board;
}
const order = async () =>
  (await load()).lists.map((list) => list.cards.map((card) => card.title).join(""));

before(async () => {
  execSync("npx prisma migrate deploy", { env: process.env, stdio: "pipe" });
  ({ auth } = await import("@/lib/auth"));
  ({ db } = await import("@/lib/db"));
  boards = await import("@/lib/boards");
  owner = await signUp("owner");
  stranger = await signUp("stranger");
});

after(async () => {
  await db?.$disconnect();
  rmSync(folder, { recursive: true, force: true });
});

beforeEach(async () => {
  requestHeaders = owner;
  await db.board.deleteMany();
  boardId = await boards.createBoard({ title: "Test", color: "sky" });
  [todo, doing] = (await load()).lists.map((list) => list.id);
  for (const letter of ["a", "b", "c"]) {
    await save({ type: "addCard", id: cardId(letter), listId: todo, title: letter });
  }
});

test("new cards are saved in the order they were added", async () => {
  assert.deepEqual(await order(), ["abc", "", ""]);
});

test("edits are saved", async () => {
  const fields = { id: cardId("b"), title: "New", description: "Notes", dueDate: "2027-01-02" };
  await save({ type: "updateCard", ...fields });
  const saved = (await load()).lists[0].cards[1];
  assert.deepEqual(saved, { ...fields, repeat: null, assignees: [], commentCount: 0 });
});

test("deleted cards stay deleted, and later adds and moves still land in order", async () => {
  await save({ type: "deleteCard", id: cardId("b") });
  await save({ type: "addCard", id: cardId("d"), listId: todo, title: "d" });
  assert.deepEqual(await order(), ["acd", "", ""]);
  await move("d", todo, 1);
  assert.deepEqual(await order(), ["adc", "", ""]);
});

test("order is saved within and between lists", async () => {
  await move("a", todo, 2);
  assert.deepEqual(await order(), ["bca", "", ""]);
  await move("c", doing, 0);
  assert.deepEqual(await order(), ["ba", "c", ""]);
  await move("a", doing, 0);
  assert.deepEqual(await order(), ["b", "ac", ""]);
  await move("c", todo, 1);
  assert.deepEqual(await order(), ["bc", "a", ""]);
});

test("a rejected change leaves the board as it was", async () => {
  await assert.rejects(move("a", todo, -1), boards.BoardError);
  await assert.rejects(move("z", todo, 0), boards.BoardError);
  await assert.rejects(
    save({ type: "updateCard", id: cardId("a"), title: " ", description: "", dueDate: null }),
    boards.BoardError,
  );
  assert.deepEqual(await order(), ["abc", "", ""]);
});

test("other people can't see or change the cards", async () => {
  requestHeaders = stranger;
  assert.equal(await boards.getBoard(boardId), null);
  await assert.rejects(move("a", doing, 0), boards.BoardError);
  await assert.rejects(save({ type: "deleteCard", id: cardId("a") }), boards.BoardError);

  // Nor by going through a board of their own.
  const theirs = await boards.createBoard({ title: "Theirs", color: "ink" });
  await assert.rejects(
    boards.saveChange(theirs, { type: "deleteCard", id: cardId("a") }),
    boards.BoardError,
  );
  requestHeaders = owner;
  assert.deepEqual(await order(), ["abc", "", ""]);
});
