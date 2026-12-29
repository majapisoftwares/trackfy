import { readFile } from "node:fs/promises";
import { ObjectId } from "mongodb";
import type { NextRequest } from "next/server";
import { logger } from "@/src/lib/server/logger";
import { getVideoCatalog, isObjectIdHex } from "@/src/lib/video/catalog";
import { readGrant } from "@/src/lib/video/access";
import { grantAllows } from "@/src/lib/video/access-rules";
import { chunkHeader, joinMediaChunks, parseByteRange } from "@/src/lib/video/chunked-media";
import { isStreamingOpen, isStreamingServer } from "@/src/lib/video/streaming-origin";
import { rewriteHlsPlaylist } from "@/src/lib/video/rewrite-hls-playlist";
import { cookieHeaderFor, parseYoutubeCookies, youtubeCookieFile } from "@/src/lib/video/youtube/cookie-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, If-Range",
  "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length",
};
const FORWARDED_HEADERS = ["content-type", "content-range", "accept-ranges", "last-modified", "etag"];
const MAX_PLAYLIST_BYTES = 16 * 1024 * 1024;

function empty(status: number, extra: Record<string, string> = {}) {
  return new Response(null, { status, headers: { ...CORS_HEADERS, "Cache-Control": "private, no-store", ...extra } });
}

function isAllowedSource(url: URL): boolean {
  const youtube = url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com");
  const media = url.hostname.endsWith(".googlevideo.com");
  const storyboard = url.hostname.endsWith(".ytimg.com") && url.pathname.startsWith("/sb/");
  return (
    url.protocol === "https:" &&
    (youtube || media || storyboard) &&
    !url.username &&
    !url.password &&
    (!url.port || url.port === "443") &&
    (url.pathname.startsWith("/videoplayback") ||
      // HLS manifests are served from youtube.com or manifest.googlevideo.com.
      url.pathname.startsWith("/api/manifest/") ||
      (youtube && url.pathname.startsWith("/api/timedtext")) ||
      storyboard)
  );
}

async function loadCookies() {
  try {
    return parseYoutubeCookies(await readFile(youtubeCookieFile(), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function readLimited(body: ReadableStream<Uint8Array>): Promise<string | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // Long movies have thousands of segments; YouTube's signed segment URLs can
    // make a single rendition playlist exceed two megabytes.
    if (size > MAX_PLAYLIST_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function proxy(request: NextRequest, id: string) {
  const source = request.nextUrl.searchParams.get("source");
  if (!isObjectIdHex(id) || !source) return empty(400);
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return empty(400);
  }
  if (!isAllowedSource(url)) return empty(400);

  const token = request.nextUrl.searchParams.get("grant");
  if (!isStreamingOpen()) {
    if (!isStreamingServer()) return empty(404);
    const { grant, access } = await readGrant(token);
    if (!grantAllows(grant, access, { videoId: id })) return empty(403);
  }

  const catalog = await getVideoCatalog();
  if (!(await catalog.videos.findOne({ _id: new ObjectId(id) }, { projection: { _id: 1 } }))) return empty(404);

  let cookies: Awaited<ReturnType<typeof loadCookies>>;
  try {
    cookies = await loadCookies();
  } catch {
    return empty(502);
  }

  const upstreamAbort = new AbortController();
  request.signal.addEventListener("abort", () => upstreamAbort.abort(), { once: true });

  let current = url;
  const fetchUpstream = async (range: string | null, ifRange: string | null = null) => {
    const connectTimeout = setTimeout(() => upstreamAbort.abort(), 20_000);
    try {
      for (let redirects = 0; ; redirects++) {
        const isManifest = current.pathname.startsWith("/api/manifest/");
        const headers = new Headers();
        const cookie = cookieHeaderFor(cookies, current);
        if (cookie) headers.set("Cookie", cookie);
        if (!isManifest && range) headers.set("Range", range);
        if (!isManifest && ifRange) headers.set("If-Range", ifRange);
        const response = await fetch(current, {
          method: request.method,
          headers,
          redirect: "manual",
          signal: upstreamAbort.signal,
          cache: "no-store",
        });
        if (response.status < 300 || response.status >= 400) return response;
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location || redirects >= 3) throw new Error("Invalid upstream redirect");
        const next = new URL(location, current);
        if (!isAllowedSource(next)) throw new Error("Upstream redirect is not allowed");
        current = next;
      }
    } finally {
      clearTimeout(connectTimeout);
    }
  };

  const requestedRange = request.headers.get("range");
  const range =
    request.method === "GET" && url.pathname.startsWith("/videoplayback") ? parseByteRange(requestedRange) : undefined;
  let response: Response;
  try {
    response = await fetchUpstream(
      range ? chunkHeader(range.start, range.end) : requestedRange,
      requestedRange ? request.headers.get("if-range") : null,
    );
  } catch (error) {
    if (!request.signal.aborted) {
      const { message, cause } = error as Error & { cause?: { code?: string } };
      logger.warn({ itag: url.searchParams.get("itag"), error: message, code: cause?.code }, "Falha ao buscar mídia do YouTube");
    }
    return empty(502);
  }

  // Upstream account cookies and redirect targets must remain on the server.
  const isPlaylist =
    current.pathname.startsWith("/api/manifest/") ||
    String(response.headers.get("content-type")).includes("mpegurl");
  if (isPlaylist && response.status === 200 && request.method === "GET" && response.body) {
    const playlist = await readLimited(response.body).catch(() => null);
    if (playlist === null) return empty(502);
    let rewritten: string;
    try {
      rewritten = rewriteHlsPlaylist(playlist, current.href, id, token);
    } catch {
      return empty(502);
    }
    return new Response(rewritten, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "private, no-store",
        "Content-Type": "application/vnd.apple.mpegurl",
      },
    });
  }

  const headers = new Headers({ ...CORS_HEADERS, "Cache-Control": "private, no-store" });
  for (const name of FORWARDED_HEADERS) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (range && response.status === 206) {
    const media = joinMediaChunks(response, range, (chunk) => fetchUpstream(chunk));
    if (!media) {
      logger.warn({ itag: url.searchParams.get("itag") }, "Resposta de mídia do YouTube sem Content-Range válido");
      await response.body?.cancel();
      return empty(502);
    }
    headers.set("Content-Length", String(media.end - media.start + 1));
    if (requestedRange) headers.set("Content-Range", `bytes ${media.start}-${media.end}/${media.total}`);
    else headers.delete("Content-Range");
    return new Response(media.body, { status: requestedRange ? 206 : 200, headers });
  }
  const length = response.headers.get("content-length");
  if (length && !response.headers.get("content-encoding")) headers.set("Content-Length", length);
  return new Response(request.method === "HEAD" ? null : response.body, { status: response.status, headers });
}

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: RouteContext) {
  return proxy(request, (await params).id);
}

export async function HEAD(request: NextRequest, { params }: RouteContext) {
  return proxy(request, (await params).id);
}

export function OPTIONS() {
  return empty(204);
}
