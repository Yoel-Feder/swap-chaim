import { useCallback, useEffect, useRef, useState } from "react";
import { NETWORK_ERROR } from "@/lib/auth-client";
import type { Chat } from "@/lib/chat-model";
import { reactToMessage, readChat, sendMessage } from "../actions";

type Options = {
  boardId: string;
  initialUnread: number;
  /** Goes up when there may be something new, so it's loaded again. */
  changes: number;
  open: boolean;
};

export function useChat({ boardId, initialUnread, changes, open }: Options) {
  const [chat, setChat] = useState<Chat | null>(null);
  const [failed, setFailed] = useState(false);
  /** Goes up with every load, so a slow answer can't replace a newer one. */
  const loads = useRef(0);

  const load = useCallback(async () => {
    const turn = ++loads.current;
    try {
      const response = await fetch(`/api/chat?board=${encodeURIComponent(boardId)}`);
      if (!response.ok) throw new Error(`Loading the chat failed: ${response.status}`);
      const next = (await response.json()) as Chat;
      if (turn !== loads.current) return;
      setChat(next);
      setFailed(false);
    } catch {
      if (turn === loads.current) setFailed(true);
    }
  }, [boardId]);

  useEffect(() => {
    if (!changes && !open) return;
    // Several at once load together.
    const timer = setTimeout(load, 50);
    return () => clearTimeout(timer);
  }, [changes, open, load]);

  // What's on screen counts as read, once someone is there to see it.
  const last = chat?.messages.at(-1)?.id;
  const unread = chat?.unread ?? initialUnread;
  useEffect(() => {
    if (!open || !last || !unread) return;
    async function read() {
      if (document.hidden || !last) return;
      try {
        await readChat(boardId, last);
        setChat((current) => current && current.messages.at(-1)?.id === last ? { ...current, unread: 0 } : current);
      } catch {
        // Offline. It stays unread until the next time.
      }
    }
    void read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [boardId, open, last, unread]);

  /** Loads the chat again after an action. Returns a message if it failed. */
  async function run(action: Promise<string | null>) {
    let error: string | null;
    try {
      error = await action;
    } catch {
      return NETWORK_ERROR;
    }
    await load();
    return error;
  }

  const send = (text: string) => run(sendMessage(boardId, text));
  const react = (messageId: string, emoji: string, on: boolean) =>
    run(reactToMessage(boardId, messageId, emoji, on));

  return { messages: chat?.messages ?? null, unread, failed, send, react };
}
