import { readFile, rename, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

// One Google login serves every Trackfy brand channel; the file always stays on
// the owner identity and brand channels are selected per request.
export function youtubeCookieFile(): string {
  return path.join(appDataDirectory() ?? process.cwd(), "youtube-cookies.txt");
}

/** Where the streaming server keeps files across releases; absent on a developer's machine. */
export function appDataDirectory(): string | undefined {
  return process.env.APP_DATA_DIR?.trim() || undefined;
}

export function youtubeExtractorArgs(channel: { dataSyncId?: string }): string | undefined {
  return channel.dataSyncId ? `youtube:data_sync_id=${channel.dataSyncId}` : undefined;
}

type NetscapeCookie = {
  domain: string;
  path: string;
  secure: boolean;
  name: string;
  value: string;
};

export function parseYoutubeCookies(file: string, now = Date.now()): NetscapeCookie[] {
  const cookies: NetscapeCookie[] = [];
  for (const line of file.split(/\r?\n/)) {
    const fields = line.replace(/^#HttpOnly_/, "").split("\t");
    if (fields.length !== 7) continue;
    const [domain, , cookiePath, secure, expires, name, value] = fields;
    if (!/(^|\.)youtube\.com$/.test(domain)) continue;
    const expiry = Number(expires);
    if (expiry && expiry * 1000 < now) continue;
    cookies.push({ domain, path: cookiePath, secure: secure === "TRUE", name, value });
  }
  return cookies;
}

export function cookieHeaderFor(cookies: NetscapeCookie[], url: URL): string | undefined {
  const matches = cookies.filter((cookie) => {
    const domain = cookie.domain.replace(/^\./, "");
    const domainMatches = cookie.domain.startsWith(".")
      ? url.hostname === domain || url.hostname.endsWith(`.${domain}`)
      : url.hostname === domain;
    return (
      domainMatches &&
      url.pathname.startsWith(cookie.path) &&
      (!cookie.secure || url.protocol === "https:")
    );
  });
  return matches.length ? matches.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") : undefined;
}

export function hasYoutubeLogin(file: string): boolean {
  const cookies = parseYoutubeCookies(file);
  return LOGIN_COOKIES.some((name) => cookies.some((cookie) => cookie.name === name));
}

const LOGIN_COOKIES = ["SID", "__Secure-3PSID", "__Secure-1PSID"];

// YouTube rotates the session cookies on every request and yt-dlp stores the new
// values in the file it read, so keeping them is what lets the login renew itself.
// The saved file keeps its modification time so the extraction cache is not
// invalidated, and a file replaced by a fresh import in the meantime is left alone.
export async function keepRotatedCookies(usedCopy: string, savedFile: string, savedMtimeMs: number): Promise<boolean> {
  try {
    const rotated = await readFile(usedCopy, "utf8");
    if (!hasYoutubeLogin(rotated)) return false;
    const current = await stat(savedFile);
    if (Math.floor(current.mtimeMs) !== Math.floor(savedMtimeMs)) return false;
    if (rotated === (await readFile(savedFile, "utf8"))) return false;
    const staging = `${savedFile}.${process.pid}.tmp`;
    await writeFile(staging, rotated, { mode: 0o600 });
    await utimes(staging, current.atimeMs / 1000, current.mtimeMs / 1000);
    await rename(staging, savedFile);
    return true;
  } catch {
    return false;
  }
}
