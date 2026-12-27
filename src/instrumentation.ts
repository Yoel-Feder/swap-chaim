/** Next.js runs this once, when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startRepeating } = await import("@/lib/repeat");
  startRepeating();
}
