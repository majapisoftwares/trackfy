import path from "node:path";
import youtubedl from "youtube-dl-exec";
import { appDataDirectory } from "./cookie-file";

// YouTube breaks old yt-dlp versions every few weeks; the streaming server keeps
// its own copy where it can update it, since the installed one is read-only there.
export function updatableYtDlpPath(): string | undefined {
  const directory = appDataDirectory();
  return directory && path.join(directory, "yt-dlp");
}

// The package exports this without declaring its type.
export const installedYtDlpPath = (youtubedl as unknown as { constants: { YOUTUBE_DL_PATH: string } }).constants.YOUTUBE_DL_PATH;

let runner: typeof youtubedl = youtubedl;

export function setYtDlp(binary: string): void {
  runner = youtubedl.create(binary) as typeof youtubedl;
}

export const ytDlp: (...args: Parameters<typeof youtubedl>) => ReturnType<typeof youtubedl> = (...args) => runner(...args);
