"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { BoardColor, Change, SharedRole } from "@/lib/board-model";
import * as boards from "@/lib/boards";
import * as chat from "@/lib/chat";
import * as comments from "@/lib/comments";
import * as sharing from "@/lib/sharing";

// Anyone can call these directly. The checks are in lib/boards.ts, lib/sharing.ts,
// lib/comments.ts and lib/chat.ts.

function describe(error: unknown) {
  if (error instanceof boards.BoardError) return error.message;
  console.error(error);
  return "Something went wrong on our side, so that wasn't saved. Try again.";
}

/** Does the work and refreshes the page. Returns a message if it failed. */
async function attempt(work: () => Promise<unknown>) {
  let error: string | null = null;
  try {
    await work();
  } catch (e) {
    error = describe(e);
  }
  refresh();
  return error;
}

/** Returns the board's new version, or a message if the change couldn't be saved. */
export async function saveChange(boardId: string, change: Change) {
  let version: number | null = null;
  const error = await attempt(async () => {
    version = await boards.saveChange(boardId, change);
  });
  return { error, version };
}

// Each of these returns a message if it couldn't be saved.

export async function sendInvite(boardId: string, input: { email: string; role: SharedRole }) {
  return attempt(() => sharing.sendInvite(boardId, input));
}

export async function cancelInvite(boardId: string, inviteId: string) {
  return attempt(() => sharing.cancelInvite(boardId, inviteId));
}

export async function acceptInvite(inviteId: string) {
  return attempt(() => sharing.acceptInvite(inviteId));
}

export async function declineInvite(inviteId: string) {
  return attempt(() => sharing.declineInvite(inviteId));
}

export async function changeRole(boardId: string, memberId: string, role: SharedRole) {
  return attempt(() => sharing.changeRole(boardId, memberId, role));
}

export async function removeMember(boardId: string, memberId: string) {
  return attempt(() => sharing.removeMember(boardId, memberId));
}

// These return the card's comments as they are now, and a message if something failed.

async function withComments(boardId: string, cardId: string, error: string | null) {
  try {
    return { error, comments: await comments.getComments(boardId, cardId) };
  } catch (e) {
    return { error: error ?? describe(e), comments: null };
  }
}

export async function loadComments(boardId: string, cardId: string) {
  return withComments(boardId, cardId, null);
}

export async function addComment(boardId: string, cardId: string, text: string) {
  const error = await attempt(() => comments.addComment(boardId, cardId, text));
  return withComments(boardId, cardId, error);
}

export async function editComment(boardId: string, cardId: string, id: string, text: string) {
  const error = await attempt(() => comments.editComment(boardId, cardId, id, text));
  return withComments(boardId, cardId, error);
}

export async function deleteComment(boardId: string, cardId: string, id: string) {
  const error = await attempt(() => comments.deleteComment(boardId, cardId, id));
  return withComments(boardId, cardId, error);
}

// The chat loads itself, so these leave the rest of the page alone.

/** Returns a message if it wasn't sent. */
export async function sendMessage(boardId: string, text: string) {
  try {
    await chat.sendMessage(boardId, text);
    return null;
  } catch (error) {
    return describe(error);
  }
}

/** Returns a message if it wasn't saved. */
export async function reactToMessage(boardId: string, messageId: string, emoji: string, on: boolean) {
  try {
    await chat.react(boardId, messageId, emoji, on);
    return null;
  } catch (error) {
    return describe(error);
  }
}

export async function readChat(boardId: string, messageId: string) {
  await chat.readChat(boardId, messageId);
}

export async function leaveBoard(boardId: string) {
  try {
    await sharing.leaveBoard(boardId);
  } catch (error) {
    return describe(error);
  }
  redirect("/");
}

export async function createBoard(input: { title: string; color: BoardColor }) {
  let id: string;
  try {
    id = await boards.createBoard(input);
  } catch (error) {
    return describe(error);
  }
  redirect(`/boards/${id}`);
}

export async function deleteBoard(boardId: string) {
  try {
    await boards.deleteBoard(boardId);
  } catch (error) {
    return describe(error);
  }
  redirect("/");
}
