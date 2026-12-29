export type PlaybackFormat = {
  format_id: string;
  format_note?: string;
  height?: number;
  width?: number;
  fps?: number;
  ext: string;
  protocol: string;
  vcodec?: string;
  acodec?: string;
  tbr?: number;
  abr?: number;
  filesize_approx?: number;
  filesize?: number;
  url: string;
};

export type PlaybackQuality = {
  id: string;
  label: string;
  video: PlaybackFormat;
  audio?: PlaybackFormat;
};

const LANDSCAPE_CANVASES = [
  [256, 144],
  [426, 240],
  [640, 360],
  [854, 480],
  [1280, 720],
  [1920, 1080],
  [2560, 1440],
  [3840, 2160],
  [7680, 4320],
];

function resolution(format: PlaybackFormat): number {
  const named = format.format_note?.match(/(\d{2,4})p(?:\d+)?/);
  if (named) return Number(named[1]);
  const width = format.width ?? 0;
  const height = format.height ?? 0;
  // YouTube names landscape qualities by their standard canvas, even when
  // cinematic footage has fewer vertical pixels (1920x800 is still 1080p).
  return (
    LANDSCAPE_CANVASES.find(([canvas]) => width > height && Math.abs(width - canvas) <= 2)?.[1] ||
    height
  );
}

export function getPlaybackQualities(formats: PlaybackFormat[]): PlaybackQuality[] {
  const audioFormats = formats
    .filter((f) => f.vcodec === "none" && f.acodec !== "none" && f.protocol === "https")
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));
  const choices = new Map<number, PlaybackQuality>();
  const score = (f: PlaybackFormat) => (f.acodec === "none" ? 0 : f.protocol === "https" ? 2 : 1);
  for (const video of formats) {
    if (
      !video.height ||
      video.vcodec === "none" ||
      !video.url ||
      !(video.protocol === "https" || video.protocol.startsWith("m3u8"))
    )
      continue;
    const audio =
      video.acodec === "none"
        ? audioFormats.find((f) => (video.ext === "webm" ? f.ext === "webm" : f.ext === "m4a")) ||
          audioFormats[0]
        : undefined;
    if (video.acodec === "none" && !audio) continue;
    const quality = resolution(video);
    const label = `${quality}p${(video.fps ?? 0) > 30 ? Math.round(video.fps ?? 0) : ""}`;
    const previous = choices.get(quality);
    if (!previous || score(video) > score(previous.video))
      choices.set(quality, { id: video.format_id, label, video, audio });
  }
  return Array.from(choices.values()).sort((a, b) => resolution(b.video) - resolution(a.video));
}
