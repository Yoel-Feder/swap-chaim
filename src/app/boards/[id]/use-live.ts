import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useSocket } from "@/components/use-socket";
import type { Board, BoardEvent, Person } from "@/lib/board-model";
import type { Presence, ServerMessage } from "@/lib/live-protocol";
import { describeEvent, placeOf, summarize } from "./live-text";

/** Who last changed a card or list. It stays put while the tab is in the background. */
export type Trace = { by: string; key: number; look: "held" | "brief" | "long" };

const TRACE_MS = { brief: 2600, long: 7000 };
const ANNOUNCE_AFTER_MS = 1200;
/** A little longer than people take between two "typing" messages. */
const TYPING_MS = 4000;

type Options = {
  board: Board;
  people: Person[];
  openCardId: string | null;
  /** Applies an event. `mark` must run in the same update. */
  onEvent: (event: BoardEvent, mark: () => void) => void;
  /** Called on connecting, with the newest version there is. */
  onLatest: (version: number) => void;
};

export function useLive({ board, people, openCardId, onEvent, onLatest }: Options) {
  const router = useRouter();
  const [you, setYou] = useState<string | null>(null);
  const [here, setHere] = useState<Presence[]>([]);
  const [traces, setTraces] = useState<Record<string, Trace>>({});
  const [missed, setMissed] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  /** Who last edited each card, and how often its comments changed. */
  const [editors, setEditors] = useState<Record<string, string>>({});
  const [commentChanges, setCommentChanges] = useState<Record<string, number>>({});

  /** Goes up when the chat may have something new. */
  const [chatChanges, setChatChanges] = useState(0);
  /** Who is writing in the chat, with a key for the last we heard of it. */
  const [typing, setTyping] = useState<Record<string, number>>({});

  /** The same as `you`, but right even before the page has caught up. */
  const yourId = useRef<string | null>(null);
  const nextKey = useRef(0);
  const away = useRef(0);
  const news = useRef<{ text: string; name: string }[]>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  function later(work: () => void, ms: number) {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      work();
    }, ms);
    timers.current.add(timer);
  }

  function dropTraces(keys: Set<number>) {
    setTraces((all) => Object.fromEntries(Object.entries(all).filter(([, t]) => !keys.has(t.key))));
  }

  /** With a key, only if nothing was heard since. */
  function stopTyping(id: string, key?: number) {
    setTyping((all) => {
      if (!(id in all) || (key !== undefined && all[id] !== key)) return all;
      return Object.fromEntries(Object.entries(all).filter(([other]) => other !== id));
    });
  }

  function announce(text: string, name: string) {
    news.current.push({ text, name });
    if (news.current.length > 1) return;
    later(() => {
      setAnnouncement(summarize(news.current));
      news.current = [];
    }, ANNOUNCE_AFTER_MS);
  }

  function receive(event: BoardEvent) {
    const name = people.find((person) => person.id === event.by)?.name ?? "Someone";
    const byYou = event.by === yourId.current;
    const place = placeOf(board, event);
    const text = describeEvent(board, event, name);

    onEvent(event, () => {
      if (event.type === "comments") {
        const { cardId } = event;
        setCommentChanges((all) => ({ ...all, [cardId]: (all[cardId] ?? 0) + 1 }));
      }
      if (byYou) return;
      if (event.type === "change" && event.change.type === "updateCard") {
        const { id } = event.change;
        setEditors((all) => ({ ...all, [id]: name }));
      }
      if (!place) return;
      const key = nextKey.current++;
      const look = document.hidden ? "held" : "brief";
      setTraces((all) => ({ ...all, [place]: { by: event.by, key, look } }));
      if (look === "brief") later(() => dropTraces(new Set([key])), TRACE_MS.brief);
    });

    if (byYou || !text) return;
    if (document.hidden) away.current++;
    announce(text, name);
  }

  /** On coming back to the tab: what changed meanwhile is still marked, and now fades. */
  function comeBack() {
    if (!away.current) return;
    const count = away.current;
    away.current = 0;
    setMissed(count);
    const keys = new Set<number>();
    const next = Object.fromEntries(
      Object.entries(traces).map(([id, trace]) => {
        if (trace.look !== "held") return [id, trace];
        const key = nextKey.current++;
        keys.add(key);
        return [id, { ...trace, key, look: "long" as const }];
      }),
    );
    setTraces(next);
    later(() => {
      dropTraces(keys);
      setMissed((current) => (current === count ? 0 : current));
    }, TRACE_MS.long);
  }

  function hear(message: ServerMessage) {
    switch (message.type) {
      case "hello":
        yourId.current = message.you;
        setYou(message.you);
        setHere(message.here);
        onLatest(message.version);
        setChatChanges((count) => count + 1);
        if (openCardId) tell({ type: "open", cardId: openCardId });
        return;
      case "here":
        return setHere(message.here);
      case "event":
        return receive(message.event);
      case "chat":
        stopTyping(message.by);
        return setChatChanges((count) => count + 1);
      case "typing": {
        const { id } = message;
        const key = nextKey.current++;
        setTyping((all) => ({ ...all, [id]: key }));
        return later(() => stopTyping(id, key), TYPING_MS);
      }
    }
  }

  const { tell, offline } = useSocket(board.id, {
    onMessage: hear,
    onLost: () => setHere([]),
    // The page says why.
    onRefused: () => router.refresh(),
  });

  const onComeBack = useEffectEvent(comeBack);
  useEffect(() => {
    const pending = timers.current;
    const visibility = () => {
      if (!document.hidden) onComeBack();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      pending.forEach(clearTimeout);
      pending.clear();
      news.current = [];
    };
  }, [board.id]);

  const onOpenCard = useEffectEvent((cardId: string | null) => tell({ type: "open", cardId }));
  useEffect(() => onOpenCard(openCardId), [openCardId]);

  return {
    you,
    chatChanges,
    typing: people.filter((person) => person.id in typing).map((person) => person.name),
    sendTyping: () => tell({ type: "typing" }),
    others: here.filter((person) => person.id !== you),
    offline,
    traces,
    missed,
    announcement,
    editors,
    commentChanges,
  };
}
