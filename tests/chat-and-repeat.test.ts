// Checks the chat and repeating cards, in a temporary database.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, mock, test } from "node:test";
import { setTellPeople } from "@/lib/live";
import { describeNotice } from "@/lib/notification-model";

// Set before anything opens the database, so the real one is never touched.
const folder = mkdtempSync(join(tmpdir(), "lineup-test-"));
process.env.DATABASE_URL = `file:${join(folder, "test.db").replaceAll("\\", "/")}`;
process.env.BETTER_AUTH_SECRET = "only-for-tests-only-for-tests-only-for-tests";
process.env.BETTER_AUTH_URL = "http://localhost:3000";

let requestHeaders = new Headers();
mock.module("next/headers", { namedExports: { headers: async () => requestHeaders } });

let boards: typeof import("@/lib/boards");
let notifications: typeof import("@/lib/notifications");
let chat: typeof import("@/lib/chat");
let repeat: typeof import("@/lib/repeat");
let db: typeof import("@/lib/db").db;
const people: Record<string, { headers: Headers; id: string }> = {};
let told: string[] = [];
let boardId: string;
let lists: string[];
const CARD = "a".repeat(24);

const as = (name: string) => void (requestHeaders = people[name].headers);
const email = (name: string) => `${name}@example.com`;

before(async () => {
  execSync("npx prisma migrate deploy", { env: process.env, stdio: "pipe" });
  const { auth } = await import("@/lib/auth");
  ({ db } = await import("@/lib/db"));
  boards = await import("@/lib/boards");
  notifications = await import("@/lib/notifications");
  chat = await import("@/lib/chat");
  repeat = await import("@/lib/repeat");
  for (const name of ["owner", "dana", "sam", "eve"]) {
    const { headers, response } = await auth.api.signUpEmail({
      body: { name, email: email(name), password: `${name}-test-password` },
      returnHeaders: true,
    });
    const cookie = headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    people[name] = { headers: new Headers({ cookie }), id: response.user.id };
  }
});

after(async () => {
  setTellPeople(undefined);
  await db?.$disconnect();
  rmSync(folder, { recursive: true, force: true });
});

beforeEach(async () => {
  as("owner");
  await db.board.deleteMany();
  boardId = await boards.createBoard({ title: "Launch", color: "sky" });
  await db.boardMember.createMany({
    data: [
      { boardId, userId: people.dana.id, role: "editor" },
      { boardId, userId: people.sam.id, role: "viewer" },
    ],
  });
  lists = (await boards.getBoard(boardId))!.lists.map((list) => list.id);
  await boards.saveChange(boardId, { type: "addCard", id: CARD, listId: lists[0], title: "Water plants" });
  told = [];
  setTellPeople((ids) => void told.push(...ids));
});

const whereIs = async () => {
  const board = (await boards.getBoard(boardId))!;
  const list = board.lists.find((other) => other.cards.some((card) => card.id === CARD))!;
  const { dueDate, repeat } = list.cards.find((card) => card.id === CARD)!;
  return [lists.indexOf(list.id), dueDate, repeat];
};
const edit = (fields: object) => boards.saveChange(boardId, { type: "updateCard", id: CARD, ...fields });

test("messages are unread for everyone but their author, until read", async () => {
  await chat.sendMessage(boardId, " Hello ");
  assert.equal((await chat.getChat(boardId)).unread, 0);
  as("sam");
  const { unread, messages } = await chat.getChat(boardId);
  assert.equal(unread, 1);
  assert.deepEqual([messages[0].text, messages[0].author, messages[0].isYours], ["Hello", "owner", false]);
  await chat.readChat(boardId, messages[0].id);
  assert.equal(await chat.getUnreadMessages(boardId), 0);
  as("dana");
  assert.equal(await chat.getUnreadMessages(boardId), 1);
});

test("reactions are counted once per person, and can be taken back", async () => {
  await chat.sendMessage(boardId, "Shipped");
  const { id } = (await chat.getChat(boardId)).messages[0];
  const shown = async () => (await chat.getChat(boardId)).messages[0].reactions;
  await chat.react(boardId, id, "🎉", true);
  await chat.react(boardId, id, "🎉", true);
  as("dana");
  await chat.react(boardId, id, "🎉", true);
  assert.deepEqual(await shown(), [{ emoji: "🎉", names: ["owner", "dana"], isYours: true }]);
  await chat.react(boardId, id, "🎉", false);
  assert.deepEqual(await shown(), [{ emoji: "🎉", names: ["owner"], isYours: false }]);
  await assert.rejects(chat.react(boardId, id, "<b>", true), boards.BoardError);
  as("sam");
  await assert.rejects(chat.react(boardId, id, "🎉", true), boards.BoardError);
  as("eve");
  await assert.rejects(chat.react(boardId, id, "🎉", true), boards.BoardError);
});

test("a card can be added with a due date, if it's a real one", async () => {
  const add = (letter: string, dueDate: string) =>
    boards.saveChange(boardId, { type: "addCard", id: letter.repeat(24), listId: lists[1], title: letter, dueDate });
  await add("b", "2027-01-03");
  assert.equal((await boards.getBoard(boardId))!.lists[1].cards[0].dueDate, "2027-01-03");
  await assert.rejects(add("c", "2027-02-30"), boards.BoardError);
});

test("only the owner and editors can write, and outsiders can't read", async () => {
  as("sam");
  await assert.rejects(chat.sendMessage(boardId, "Hi"), boards.BoardError);
  as("eve");
  await assert.rejects(chat.getChat(boardId), boards.BoardError);
  await assert.rejects(chat.sendMessage(boardId, "Hi"), boards.BoardError);
  as("dana");
  await assert.rejects(chat.sendMessage(boardId, "   "), boards.BoardError);
});

test("a mention notifies people on the board, until they read the chat", async () => {
  await chat.sendMessage(boardId, "@Dana and @eve, ask me@sam or @owner");
  assert.deepEqual(told, [people.dana.id]);
  as("dana");
  const { notices } = await notifications.getNotices();
  assert.equal(describeNotice(notices[0]).join(""), "owner mentioned you in the chat on Launch");
  await chat.readChat(boardId, (await chat.getChat(boardId)).messages[0].id);
  assert.equal(await notifications.getUnreadCount(), 0);
});

test("a repeating card comes back to its list on its next day", async () => {
  await edit({ dueDate: "2027-01-03", repeat: "weekly" });
  await boards.saveChange(boardId, { type: "moveCard", id: CARD, listId: lists[2], index: 0 });
  const { version } = (await boards.getBoard(boardId))!;
  await repeat.bringBackCards("2027-01-09");
  assert.deepEqual(await whereIs(), [2, "2027-01-03", "weekly"]);
  await repeat.bringBackCards("2027-01-10");
  await repeat.bringBackCards("2027-01-10");
  assert.deepEqual(await whereIs(), [0, "2027-01-10", "weekly"]);
  assert.equal((await boards.getBoard(boardId))!.version, version + 1);
});

test("a card needs a due date to repeat, and people can't bring one back themselves", async () => {
  await edit({ repeat: "daily" });
  assert.deepEqual(await whereIs(), [0, null, null]);
  await edit({ dueDate: "2027-01-03", repeat: "daily" });
  await edit({ dueDate: null });
  assert.deepEqual(await whereIs(), [0, null, null]);
  await assert.rejects(edit({ dueDate: "2027-01-03", repeat: "hourly" }), boards.BoardError);
  const fake = { type: "repeatCard" as const, id: CARD, listId: lists[1], dueDate: "2027-01-03" };
  await assert.rejects(boards.saveChange(boardId, fake), boards.BoardError);
});
