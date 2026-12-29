export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.STREAMING_SERVER !== "1") return;
  const { startStreamingServer } = await import("./src/lib/video/streaming-server");
  await startStreamingServer();
}
