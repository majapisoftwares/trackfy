export function rewriteHlsPlaylist(playlist: string, baseUrl: string, videoId: string): string {
  const local = (value: string) =>
    `/api/media/${videoId}?source=${encodeURIComponent(new URL(value, baseUrl).href)}`;
  return playlist
    .split(/\r?\n/)
    .map((line) => {
      if (!line.trim()) return line;
      if (!line.startsWith("#")) return local(line.trim());
      return line.replace(/URI="([^"]+)"/g, (_, uri: string) => `URI="${local(uri)}"`);
    })
    .join("\n");
}
