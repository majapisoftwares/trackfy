// Vercel has no persistent disk and forbids media proxies, so in production the
// site only checks who may watch and the video comes from this other server.
export function streamingOrigin(env: Record<string, string | undefined> = process.env): string {
  return (env.STREAMING_ORIGIN || (env.VERCEL ? "https://stream.trackfy.com" : "")).replace(/\/$/, "");
}

export function isStreamingServer(env: Record<string, string | undefined> = process.env): boolean {
  return env.STREAMING_SERVER === "1";
}

/** Local development plays directly, without the login and the list of allowed videos. */
export function isStreamingOpen(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV !== "production" && !isStreamingServer(env) && !streamingOrigin(env);
}
