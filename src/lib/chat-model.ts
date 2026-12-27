// The chat as the browser sees it.

export const MAX_MESSAGE = 1000;

export const REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "✅"] as const;
/** One emoji on a message, and who chose it. */
export type Reaction = { emoji: string; names: string[]; isYours: boolean };

export type ChatMessage = {
  id: string;
  text: string;
  author: string;
  isYours: boolean;
  createdAt: string;
  reactions: Reaction[];
};
/** The newest messages, oldest first. */
export type Chat = { messages: ChatMessage[]; unread: number };

const LETTER = /[\p{L}\p{N}_]/u;

/** Cuts text up around each @name of someone on the board. */
export function splitMentions(text: string, names: string[]) {
  // The longest first, so "@Dana Levi" isn't taken for "@Dana".
  const byLength = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length);
  const parts: { text: string; name: string | null }[] = [];
  let start = 0;
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    // Not in the middle of a word, such as an email address.
    if (at < start || LETTER.test(text[at - 1] ?? "")) continue;
    const name = byLength.find((other) => {
      const end = at + 1 + other.length;
      return (
        text.slice(at + 1, end).toLowerCase() === other.toLowerCase() &&
        !LETTER.test(text[end] ?? "")
      );
    });
    if (!name) continue;
    if (at > start) parts.push({ text: text.slice(start, at), name: null });
    start = at + 1 + name.length;
    parts.push({ text: text.slice(at, start), name });
  }
  if (start < text.length) parts.push({ text: text.slice(start), name: null });
  return parts;
}
