import { mediaUrl } from "./media-url.ts";

export function rewriteHlsPlaylist(playlist: string, baseUrl: string, videoId: string, grant?: string | null): string {
  const local = (value: string) => mediaUrl(videoId, new URL(value, baseUrl).href, { grant });
  return playlist
    .split(/\r?\n/)
    .map((line) => {
      if (!line.trim()) return line;
      if (!line.startsWith("#")) return local(line.trim());
      return line.replace(/URI="([^"]+)"/g, (_, uri: string) => `URI="${local(uri)}"`);
    })
    .join("\n");
}
