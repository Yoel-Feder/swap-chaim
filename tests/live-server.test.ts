// Connects real WebSockets to the live server. Access is decided by the test.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { WebSocket } from "ws";
import type { BoardEvent } from "@/lib/board-model";
import type { ServerMessage } from "@/lib/live-protocol";
import { createLiveServer, type Access } from "@/lib/live-server";

const BOARD = "b".repeat(24);
const OTHER_BOARD = "c".repeat(24);
const CARD = "a".repeat(24);

let server: Server;
let live: ReturnType<typeof createLiveServer>;
let port: number;
/** The people allowed on BOARD. Anyone else is logged in but has no access. */
let allowed: Set<string>;
let loggedOut: Set<string>;
let checkDelay: number;
const sockets: WebSocket[] = [];

async function check(boardId: string, cookie: string): Promise<Access> {
  const can = allowed.has(cookie) || boardId === OTHER_BOARD;
  const out = !cookie || loggedOut.has(cookie);
  await new Promise((resolve) => setTimeout(resolve, checkDelay));
  if (out) return { userId: null, version: null };
  return { userId: cookie, version: can ? 7 : null };
}

async function start(beatMs?: number) {
  live = createLiveServer({ check, origin: "https://lineup.example", beatMs });
  server = createServer();
  server.on("upgrade", live.upgrade);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
}
async function stop() {
  for (const socket of sockets.splice(0)) socket.terminate();
  live.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

beforeEach(async () => {
  allowed = new Set(["dana", "sam"]);
  loggedOut = new Set();
  checkDelay = 0;
  await start();
});
afterEach(stop);

type Options = { board?: string | null; origin?: string };

function connect(cookie: string, { board = BOARD, origin = `http://127.0.0.1:${port}` }: Options = {}) {
  const query = board === null ? "" : `?board=${board}`;
  const socket = new WebSocket(`ws://127.0.0.1:${port}/live${query}`, { headers: { cookie, origin } });
  sockets.push(socket);
  const messages: ServerMessage[] = [];
  socket.on("message", (data) => messages.push(JSON.parse(String(data))));
  socket.on("error", () => {});
  const closed = new Promise<number>((resolve) => socket.on("close", resolve));
  const until = async <T>(find: (all: ServerMessage[]) => T | undefined | false) => {
    for (let i = 0; i < 300; i++) {
      const found = find(messages);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`Never arrived. Got ${JSON.stringify(messages)}`);
  };
  return {
    socket,
    messages,
    closed,
    until,
    hello: () => until((all) => all.find((m) => m.type === "hello")),
    events: () => messages.flatMap((m) => (m.type === "event" ? [m.event.version] : [])),
  };
}

const event = (version: number): BoardEvent => ({
  type: "change",
  version,
  by: "dana",
  change: { type: "deleteCard", id: CARD },
});

test("everyone on a board gets its changes in order, and other boards don't", async () => {
  const [dana, sam, elsewhere] = [connect("dana"), connect("sam"), connect("eve", { board: OTHER_BOARD })];
  const hello = await dana.hello();
  assert.ok(hello.type === "hello" && hello.you === "dana" && hello.version === 7);
  await Promise.all([sam.hello(), elsewhere.hello()]);
  for (let version = 8; version < 28; version++) live.publish(BOARD, event(version));
  await Promise.all([dana, sam].map((c) => c.until(() => c.events().length === 20)));
  const expected = Array.from({ length: 20 }, (_, i) => i + 8);
  assert.deepEqual(dana.events(), expected);
  assert.deepEqual(sam.events(), expected);
  assert.deepEqual(elsewhere.events(), []);
});

test("the chat only says there's something new, and typing reaches everyone else", async () => {
  const [dana, sam, elsewhere] = [connect("dana"), connect("sam"), connect("eve", { board: OTHER_BOARD })];
  await Promise.all([dana.hello(), sam.hello(), elsewhere.hello()]);
  dana.socket.send(JSON.stringify({ type: "typing", extra: "ignored" }));
  await sam.until((all) => all.find((m) => m.type === "typing" && m.id === "dana"));
  live.publishChat(BOARD, "dana");
  await Promise.all([dana, sam].map((c) => c.until((all) => all.find((m) => m.type === "chat"))));
  assert.ok(!dana.messages.some((m) => m.type === "typing"));
  assert.ok(!elsewhere.messages.some((m) => m.type === "typing" || m.type === "chat"));
});

test("people without access or a login are turned away", async () => {
  assert.equal(await connect("eve").closed, 4403);
  assert.equal(await connect("").closed, 4401);
});

test("other sites and malformed boards are refused before connecting", async () => {
  for (const options of [{ origin: "https://evil.example" }, { origin: "null" }, { board: "../x" }]) {
    const client = connect("dana", options);
    const status = await new Promise((resolve) =>
      client.socket.on("unexpected-response", (_, response) => resolve(response.statusCode)),
    );
    assert.equal(status, 403);
  }
  await connect("dana", { origin: "https://lineup.example" }).hello();
});

test("someone removed is cut off before the next change", async () => {
  const [dana, sam] = [connect("dana"), connect("sam")];
  await Promise.all([dana.hello(), sam.hello()]);
  checkDelay = 50;
  allowed.delete("sam");
  live.publish(BOARD, { type: "people", version: 8, by: "dana" });
  live.publish(BOARD, event(9));
  assert.equal(await sam.closed, 4403);
  await dana.until(() => dana.events().length === 2);
  assert.deepEqual(sam.events(), []);
  await dana.until((all) => {
    const last = all.findLast((m) => m.type === "here");
    return last?.type === "here" && last.here.length === 1;
  });
});

test("someone removed while connecting doesn't get in", async () => {
  checkDelay = 40;
  const sam = connect("sam");
  await new Promise((resolve) => sam.socket.on("open", resolve));
  allowed.delete("sam");
  live.publish(BOARD, { type: "people", version: 8, by: "dana" });
  live.publish(BOARD, event(9));
  assert.equal(await sam.closed, 4403);
  assert.deepEqual(sam.events(), []);
});

test("presence shows each person once, with every card they have open", async () => {
  const [dana, first, second] = [connect("dana"), connect("sam"), connect("sam")];
  await Promise.all([dana.hello(), first.hello(), second.hello()]);
  const samIs = (cards: string[] | null) =>
    dana.until((all) => {
      const last = all.findLast((m) => m.type === "here");
      if (last?.type !== "here") return false;
      const sams = last.here.filter((person) => person.id === "sam");
      if (!cards) return sams.length === 0;
      return sams.length === 1 && JSON.stringify(sams[0].cards) === JSON.stringify(cards);
    });
  await samIs([]);
  first.socket.send(JSON.stringify({ type: "open", cardId: CARD }));
  await samIs([CARD]);
  first.socket.close();
  await samIs([]);
  second.socket.close();
  await samIs(null);
});

test("bad messages end the connection", async () => {
  for (const bad of ["nonsense", "null", '{"type":"change"}', '{"type":"open","cardId":"<b>"}', "x".repeat(600)]) {
    const client = connect("dana");
    await client.hello();
    client.socket.send(bad);
    await client.closed;
  }
});

test("a login that ends is noticed without anything else happening", async () => {
  await stop();
  await start(60);
  const dana = connect("dana");
  await dana.hello();
  loggedOut.add("dana");
  assert.equal(await dana.closed, 4401);
});

/** Connects without a board, to hear about notifications. */
const inbox = (cookie: string) => connect(cookie, { board: null });

test("only the people told hear that their notifications changed, on every page", async () => {
  const [first, second, sam, dana] = [inbox("dana"), inbox("dana"), inbox("sam"), connect("dana")];
  const heard = (client: ReturnType<typeof connect>) =>
    client.messages.filter((message) => message.type === "notices").length;
  await Promise.all([first, second, sam].map((client) => client.until(() => heard(client) === 1)));
  await dana.hello();
  live.tellPeople(["dana", "dana", "nobody"]);
  await Promise.all([first, second].map((client) => client.until(() => heard(client) === 2)));
  live.tellPeople(["sam"]);
  await sam.until(() => heard(sam) === 2);
  assert.equal(heard(first), 2);
  assert.equal(heard(dana), 0, "a board's connection carries only the board");
  assert.ok(first.messages.every((message) => Object.keys(message).length === 1), "it says nothing else");
});

test("notifications need a login and the site's own origin, and take no messages", async () => {
  assert.equal(await inbox("").closed, 4401);
  const other = connect("dana", { board: null, origin: "https://evil.example" });
  const status = await new Promise((resolve) =>
    other.socket.on("unexpected-response", (_, response) => resolve(response.statusCode)),
  );
  assert.equal(status, 403);
  const dana = inbox("dana");
  await dana.until((all) => all.find((message) => message.type === "notices"));
  dana.socket.send("{}");
  await dana.closed;
});
