"use client";

import { useEffect, useRef, useState } from "react";
import { SmallButton } from "@/components/ui";
import type { List } from "@/lib/board-model";
import { formatDay } from "@/lib/dates";
import { parseCommands, type Command } from "@/lib/voice-commands";
import { useToday } from "./use-browser";

// TypeScript doesn't know the browser's speech recognition yet.
type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type Recognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: Heard) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};
type SpeechWindow = {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The browser isn't allowed to use the microphone. Allow it next to the address, then try again.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs an internet connection.",
  "no-speech": "I didn't hear anything. Try again.",
};
const SHOW_MS = 6000;

type Props = { lists: List[]; onCommand: (command: Command) => void };

const dayName = (day: string) => formatDay(day, { weekday: "short", month: "short", day: "numeric" });

function describe(command: Command) {
  switch (command.type) {
    case "addCard":
      return `Added “${command.title}” to ${command.list.title}${command.dueDate ? `, due ${dayName(command.dueDate)}` : ""}.`;
    case "setDate":
      return `“${command.title}” is due ${dayName(command.dueDate)}.`;
    case "addList":
      return `Added list “${command.title}”.`;
    case "moveCard":
      return `Moved “${command.title}” to ${command.list.title}.`;
    case "openCard":
      return `Opened “${command.title}”.`;
  }
}

/** Listens for one command each time it's pressed. */
export function VoiceControl({ lists, onCommand }: Props) {
  const today = useToday() ?? "";
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  // Cards can change while someone is speaking.
  const latest = useRef({ lists, onCommand, today });
  useEffect(() => {
    latest.current = { lists, onCommand, today };
  });

  useEffect(() => () => recognition.current?.abort(), []);
  useEffect(() => {
    if (listening || !message) return;
    const timer = setTimeout(() => setMessage(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [listening, message]);

  function run(alternatives: string[]) {
    const { lists, onCommand, today } = latest.current;
    const results = alternatives.map((said) => parseCommands(said, lists, today));
    // The browser's second guess is sometimes the one that makes sense.
    const commands = results.find((result) => typeof result !== "string");
    if (!commands || typeof commands === "string") return setMessage(String(results[0]));
    commands.forEach(onCommand);
    setMessage(commands.map(describe).join(" "));
  }

  function start() {
    const speech = window as unknown as SpeechWindow;
    const Speech = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
    if (!Speech) return setMessage("This browser can't listen. Use voice control in Chrome.");
    const current = new Speech();
    recognition.current = current;
    current.lang = "en-US";
    current.interimResults = true;
    current.maxAlternatives = 5;
    current.onresult = ({ results }) => {
      const result = results[results.length - 1];
      if (result.isFinal) run(Array.from(result, (option) => option.transcript));
      else setMessage(`“${result[0].transcript}”`);
    };
    current.onerror = ({ error }) => {
      if (error !== "aborted") setMessage(PROBLEMS[error] ?? "That didn't work. Try again.");
    };
    current.onend = () => {
      if (recognition.current !== current) return;
      recognition.current = null;
      setListening(false);
    };
    setMessage(null);
    setListening(true);
    current.start();
  }

  function stop() {
    recognition.current?.abort();
    setMessage(null);
  }

  return (
    <>
      <SmallButton
        look={listening ? "danger" : "quiet"}
        className={`h-9 px-2 sm:px-3 ${listening ? "listening" : ""}`}
        aria-pressed={listening}
        onClick={listening ? stop : start}
      >
        <span className="flex items-center gap-2">
          <svg viewBox="0 0 14 18" className="h-4" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M4 4a3 3 0 0 1 6 0v4a3 3 0 0 1-6 0zM1 8a6 6 0 0 0 12 0M7 14v3" />
          </svg>
          {listening ? "Stop" : "Voice"}
        </span>
      </SmallButton>
      <div role="status">
        {(listening || message) && (
          <p className="fixed inset-x-4 bottom-4 z-20 mx-auto w-fit max-w-lg rounded-[3px] border border-ink bg-paper px-4 py-3 text-sm text-ink">
            {message ?? `Listening… Try “add milk to ${lists[0]?.title ?? "To do"} tomorrow”.`}
          </p>
        )}
      </div>
    </>
  );
}
