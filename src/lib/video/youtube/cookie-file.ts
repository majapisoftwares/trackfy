import path from "node:path";

// One Google login serves every Trackfy brand channel; the file always stays on
// the owner identity and brand channels are selected per request.
export function youtubeCookieFile(): string {
  return path.join(process.cwd(), "youtube-cookies.txt");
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
