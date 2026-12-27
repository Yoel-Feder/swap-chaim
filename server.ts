// Runs the app and its live updates on one port: npm run dev, or npm start after a build.
import { createServer, Server } from "node:http";
import type { Access } from "@/lib/live-server";

const dev = process.argv.includes("--dev");
const port = Number(process.env.PORT) || 3000;

async function main() {
  // Next.js and React read this as they load, so it has to be set first.
  Object.assign(process.env, { NODE_ENV: dev ? "development" : "production" });
  const { default: next } = await import("next");
  const { createLiveServer } = await import("@/lib/live-server");
  const { setPublishChat, setPublisher, setTellPeople } = await import("@/lib/live");
  const { LIVE_PATH } = await import("@/lib/live-protocol");

  // Next.js answers every upgrade on the server it's given, and would cut off ours. So
  // it gets a stand-in that never listens, and is passed only the upgrades meant for it.
  const upgradesForNext = new Server();
  const app = next({ dev, port, httpServer: upgradesForNext });
  await app.prepare();
  const handle = app.getRequestHandler();

  const live = createLiveServer({
    // Asks over HTTP so that logins and roles are checked in one place, lib/boards.ts.
    check: async (boardId, cookie) => {
      const url = `http://127.0.0.1:${port}/api/live?board=${encodeURIComponent(boardId)}`;
      const response = await fetch(url, { headers: { cookie }, signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`Checking access failed: ${response.status}`);
      return (await response.json()) as Access;
    },
    origin: process.env.BETTER_AUTH_URL && new URL(process.env.BETTER_AUTH_URL).origin,
  });
  setPublisher(live.publish);
  setPublishChat(live.publishChat);
  setTellPeople(live.tellPeople);

  const server = createServer((request, response) => void handle(request, response));
  server.on("upgrade", (request, socket, head) => {
    socket.on("error", () => socket.destroy());
    const path = request.url?.split("?")[0];
    if (path === LIVE_PATH) live.upgrade(request, socket, head);
    else if (!upgradesForNext.emit("upgrade", request, socket, head)) socket.destroy();
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${port} is already in use.` : error);
    process.exit(1);
  });
  server.listen(port, () => console.log(`> Ready on http://localhost:${port}`));

  const stop = () => {
    live.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
