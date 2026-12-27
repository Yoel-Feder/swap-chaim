import type { NextRequest } from "next/server";
import { BoardError, getUser } from "@/lib/boards";
import { getChat } from "@/lib/chat";

/** A board's chat, for someone who can open the board. */
export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  if (!(await getUser())) return Response.json(null, { status: 401, headers });
  try {
    return Response.json(await getChat(request.nextUrl.searchParams.get("board") ?? ""), { headers });
  } catch (error) {
    if (error instanceof BoardError) return Response.json(null, { status: 404, headers });
    throw error;
  }
}
