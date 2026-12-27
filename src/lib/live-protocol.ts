import type { BoardEvent } from "@/lib/board-model";

// What the browser and the WebSocket server say to each other.

export const LIVE_PATH = "/live";

// Connecting with a board gives its changes. Without one, it gives your notifications.

/** Someone looking at the board, and the cards they have open. */
export type Presence = { id: string; cards: string[] };

export type ServerMessage =
  | { type: "hello"; you: string; version: number; here: Presence[] }
  | { type: "event"; event: BoardEvent }
  | { type: "here"; here: Presence[] }
  // Someone wrote in the chat. As with notifications, the browser loads what it says.
  | { type: "chat"; by: string }
  | { type: "typing"; id: string }
  // Your notifications changed, or you just connected. It never says what they are:
  // the browser loads them, which checks who is asking.
  | { type: "notices" }
  // Lets the browser notice a connection that died without closing.
  | { type: "beat" };

/** Changes aren't sent this way. They go through the server actions, which check them. */
export type ClientMessage = { type: "open"; cardId: string | null } | { type: "typing" };

export const BEAT_MS = 25_000;

/** Reasons for closing a connection that the page should be loaded again for. */
export const CLOSE_LOGGED_OUT = 4401;
export const CLOSE_NO_ACCESS = 4403;
export const CLOSE_TRY_LATER = 1013;
