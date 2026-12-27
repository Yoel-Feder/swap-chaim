import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import type { BoardEvent } from "@/lib/board-model";
import {
  BEAT_MS,
  CLOSE_LOGGED_OUT,
  CLOSE_NO_ACCESS,
  CLOSE_TRY_LATER,
  type ClientMessage,
  type Presence,
  type ServerMessage,
} from "@/lib/live-protocol";

// Keeps track of who is looking at each board and sends them what changes. It never
// reads the database: `check` asks the app, where the rules about access are.

export type Access = { userId: string | null; version: number | null };
type Options = {
  /** With an empty board id, only says who is asking. */
  check: (boardId: string, cookie: string) => Promise<Access>;
  /** The site's own address. Pages on other sites can't connect. */
  origin?: string;
  beatMs?: number;
};

type Client = {
  socket: WebSocket;
  cookie: string;
  userId: string;
  openCard: string | null;
  alive: boolean;
  /** Messages received since the last beat. */
  received: number;
};
/** One page waiting to hear that someone's notifications changed. */
type Inbox = { socket: WebSocket; alive: boolean };
type Room = { clients: Set<Client>; queue: Promise<void>; waiting: number };

const ID = /^[a-z0-9]{20,40}$/;
const MAX_MESSAGE_BYTES = 512;
const MAX_MESSAGES_PER_BEAT = 200;
const MAX_CONNECTIONS_PER_PERSON = 30;
/** Someone this far behind is dropped. They load the board again when they reconnect. */
const MAX_BUFFERED_BYTES = 1_000_000;

export function createLiveServer({ check, origin, beatMs = BEAT_MS }: Options) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const rooms = new Map<string, Room>();
  const inboxes = new Map<string, Set<Inbox>>();

  /** Runs work on a board one piece at a time, so nobody removed is sent a later change. */
  function enqueue(boardId: string, work: (room: Room) => Promise<void> | void) {
    let room = rooms.get(boardId);
    if (!room) rooms.set(boardId, (room = { clients: new Set(), queue: Promise.resolve(), waiting: 0 }));
    const current = room;
    current.waiting++;
    current.queue = current.queue
      .then(() => work(current))
      .catch((error) => console.error("Live updates:", error))
      .then(() => {
        current.waiting--;
        if (!current.clients.size && !current.waiting) rooms.delete(boardId);
      });
    return current.queue;
  }

  function send(client: { socket: WebSocket }, message: ServerMessage) {
    if (client.socket.readyState !== client.socket.OPEN) return;
    if (client.socket.bufferedAmount > MAX_BUFFERED_BYTES) return client.socket.terminate();
    client.socket.send(JSON.stringify(message));
  }

  function whoIsHere(room: Room) {
    const cards = new Map<string, Set<string>>();
    for (const { userId, openCard } of room.clients) {
      const open = cards.get(userId) ?? new Set();
      if (openCard) open.add(openCard);
      cards.set(userId, open);
    }
    return Array.from(cards, ([id, open]): Presence => ({ id, cards: [...open] }));
  }

  function sendPresence(room: Room) {
    const here = whoIsHere(room);
    for (const client of room.clients) send(client, { type: "here", here });
  }

  /** Returns why someone can't be connected, or null if they can. */
  async function refusal(boardId: string, cookie: string, userId?: string) {
    try {
      const access = await check(boardId, cookie);
      if (!access.userId || (userId && access.userId !== userId)) return CLOSE_LOGGED_OUT;
      if (access.version === null) return CLOSE_NO_ACCESS;
      return { userId: access.userId, version: access.version };
    } catch {
      return CLOSE_TRY_LATER;
    }
  }

  async function recheck(boardId: string, room: Room) {
    let left = false;
    await Promise.all(
      Array.from(room.clients, async (client) => {
        const result = await refusal(boardId, client.cookie, client.userId);
        if (typeof result !== "number") return;
        left = room.clients.delete(client) || left;
        client.socket.close(result);
      }),
    );
    if (left) sendPresence(room);
  }

  function connectionsOf(userId: string) {
    let count = 0;
    for (const room of rooms.values()) {
      for (const client of room.clients) if (client.userId === userId) count++;
    }
    return count;
  }

  function join(socket: WebSocket, boardId: string, cookie: string) {
    // What the browser says before it's let in, so it isn't lost.
    let openCard: string | null = null;
    let client: Client | null = null;

    socket.on("error", () => socket.terminate());
    socket.on("message", (data) => {
      if (client && ++client.received > MAX_MESSAGES_PER_BEAT) return socket.terminate();
      const message = parse(String(data));
      if (!message) return socket.terminate();
      if (message.type === "typing") {
        if (!client) return;
        for (const other of rooms.get(boardId)?.clients ?? []) {
          if (other.userId !== client.userId) send(other, { type: "typing", id: client.userId });
        }
        return;
      }
      openCard = message.cardId;
      if (!client || client.openCard === openCard) return;
      client.openCard = openCard;
      const room = rooms.get(boardId);
      if (room) sendPresence(room);
    });
    socket.on("close", () => {
      if (!client) return;
      const leaving = client;
      enqueue(boardId, (room) => {
        if (room.clients.delete(leaving)) sendPresence(room);
      });
    });

    enqueue(boardId, async (room) => {
      const access = await refusal(boardId, cookie);
      if (typeof access === "number") return socket.close(access);
      if (connectionsOf(access.userId) >= MAX_CONNECTIONS_PER_PERSON) {
        return socket.close(CLOSE_TRY_LATER);
      }
      if (socket.readyState !== socket.OPEN) return;
      client = { socket, cookie, userId: access.userId, openCard, alive: true, received: 0 };
      const joined = client;
      socket.on("pong", () => (joined.alive = true));
      room.clients.add(joined);
      const { userId: you, version } = access;
      send(joined, { type: "hello", you, version, here: whoIsHere(room) });
      sendPresence(room);
    });
  }

  async function openInbox(socket: WebSocket, cookie: string) {
    socket.on("error", () => socket.terminate());
    // The browser has nothing to say here.
    socket.on("message", () => socket.terminate());
    let userId: string | null;
    try {
      ({ userId } = await check("", cookie));
    } catch {
      return socket.close(CLOSE_TRY_LATER);
    }
    if (!userId) return socket.close(CLOSE_LOGGED_OUT);
    const pages = inboxes.get(userId) ?? new Set();
    if (pages.size >= MAX_CONNECTIONS_PER_PERSON) return socket.close(CLOSE_TRY_LATER);
    if (socket.readyState !== socket.OPEN) return;

    const inbox: Inbox = { socket, alive: true };
    const owner = userId;
    pages.add(inbox);
    inboxes.set(owner, pages);
    socket.on("pong", () => (inbox.alive = true));
    socket.on("close", () => {
      pages.delete(inbox);
      if (!pages.size && inboxes.get(owner) === pages) inboxes.delete(owner);
    });
    // Sent now that nothing can be missed, so whatever is loaded next is up to date.
    send(inbox, { type: "notices" });
  }

  function tellPeople(userIds: Iterable<string>) {
    for (const userId of new Set(userIds)) {
      for (const inbox of inboxes.get(userId) ?? []) send(inbox, { type: "notices" });
    }
  }

  function fromOwnSite(request: IncomingMessage) {
    const from = request.headers.origin;
    if (!from || !URL.canParse(from)) return false;
    return from === origin || new URL(from).host === request.headers.host;
  }

  function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    const boardId = new URL(request.url ?? "/", "http://localhost").searchParams.get("board");
    if (!fromOwnSite(request) || (boardId !== null && !ID.test(boardId))) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    const cookie = request.headers.cookie ?? "";
    sockets.handleUpgrade(request, socket, head, (ws) => {
      if (boardId === null) void openInbox(ws, cookie);
      else join(ws, boardId, cookie);
    });
  }

  function publish(boardId: string, event: BoardEvent) {
    if (!rooms.has(boardId)) return;
    enqueue(boardId, async (room) => {
      if (event.type === "people") await recheck(boardId, room);
      for (const client of room.clients) send(client, { type: "event", event });
    });
  }

  function publishChat(boardId: string, by: string) {
    if (!rooms.has(boardId)) return;
    enqueue(boardId, (room) => {
      for (const client of room.clients) send(client, { type: "chat", by });
    });
  }

  // Finds dead connections, and logins that have ended.
  const beat = setInterval(() => {
    for (const [boardId, room] of rooms) {
      for (const client of room.clients) {
        if (!client.alive) {
          client.socket.terminate();
          continue;
        }
        client.alive = false;
        client.received = 0;
        client.socket.ping();
        send(client, { type: "beat" });
      }
      enqueue(boardId, (current) => recheck(boardId, current));
    }
    // Logins aren't checked again here: these pages are told nothing but to load again.
    for (const pages of inboxes.values()) {
      for (const inbox of pages) {
        if (!inbox.alive) {
          inbox.socket.terminate();
          continue;
        }
        inbox.alive = false;
        inbox.socket.ping();
        send(inbox, { type: "beat" });
      }
    }
  }, beatMs);
  beat.unref();

  function close() {
    clearInterval(beat);
    for (const socket of sockets.clients) socket.close(1012);
    sockets.close();
  }

  return { upgrade, publish, publishChat, tellPeople, close };
}

function parse(data: string): ClientMessage | null {
  try {
    const message = JSON.parse(data);
    const { type, cardId } = message;
    if (type === "typing") return { type };
    if (type !== "open" || (cardId !== null && !(typeof cardId === "string" && ID.test(cardId)))) {
      return null;
    }
    return { type, cardId };
  } catch {
    return null;
  }
}
