export function mediaUrl(videoId: string, source: string, access?: { origin?: string; grant?: string | null }): string {
  const grant = access?.grant ? `&grant=${access.grant}` : "";
  return `${access?.origin ?? ""}/api/media/${videoId}?source=${encodeURIComponent(source)}${grant}`;
}
