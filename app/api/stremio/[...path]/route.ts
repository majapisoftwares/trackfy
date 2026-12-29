import { ObjectId, type Filter } from "mongodb";
import type { NextRequest } from "next/server";
import { getVideoCatalog, type MovieDocument, type ShowDocument } from "@/src/lib/video/catalog";
import { getPlaybackQualities } from "@/src/lib/video/playback-qualities";
import { isStreamingOpen } from "@/src/lib/video/streaming-origin";
import { getWatchInfo } from "@/src/lib/video/watch-info";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Cache-Control": "no-store",
};

const manifest = {
  id: "org.trackfy.addon",
  version: "1.0.0",
  name: "Trackfy",
  description: "Filmes e séries do catálogo Trackfy.",
  types: ["movie", "series"],
  resources: [
    "catalog",
    { name: "meta", types: ["movie", "series"], idPrefixes: ["tt", "trackfy:"] },
    { name: "stream", types: ["movie", "series"], idPrefixes: ["tt", "trackfy:"] },
  ],
  catalogs: ["movie", "series"].map((type) => ({
    type,
    id: "trackfy",
    name: "Trackfy",
    extra: [
      { name: "search", isRequired: false },
      { name: "skip", isRequired: false },
    ],
  })),
};

type Title = MovieDocument | ShowDocument;

function json(payload: unknown, status = 200) {
  return Response.json(payload, { status, headers: HEADERS });
}

function titleId(title: Pick<Title, "imdbId" | "_id">) {
  return /^tt\d+$/.test(title.imdbId) ? title.imdbId : `trackfy:${title._id.toHexString()}`;
}

function meta(title: Title, type: string) {
  return {
    id: titleId(title),
    type,
    name: title.title,
    poster: title.posterUrl,
    background: title.backdropUrl,
    description: title.overview,
    releaseInfo: title.releaseDate?.getFullYear().toString(),
  };
}

function publicOrigin(request: NextRequest) {
  const host = String(request.headers.get("x-forwarded-host") || request.headers.get("host")).split(",")[0].trim();
  const protocol = String(request.headers.get("x-forwarded-proto") || "http").split(",")[0];
  return new URL(`${protocol === "https" ? "https" : "http"}://${host}`).origin;
}

async function handle(request: NextRequest, parts: string[]) {
  // Stremio has no Trackfy login, so it would show the closed catalog to anyone.
  if (!isStreamingOpen()) return new Response(null, { status: 404, headers: HEADERS });
  if (parts.length === 1 && parts[0] === "manifest.json") return json(manifest);
  if (parts.length < 3 || parts.length > 4 || !parts[parts.length - 1].endsWith(".json"))
    return new Response(null, { status: 404, headers: HEADERS });
  const [resource, type] = parts;
  const id = parts[2].replace(/\.json$/, "");
  if (!["movie", "series"].includes(type)) return new Response(null, { status: 404, headers: HEADERS });
  const extras = new URLSearchParams(parts.length === 4 ? parts[3].slice(0, -5) : "");
  const catalog = await getVideoCatalog();
  const collection = type === "movie" ? catalog.movies : catalog.shows;
  try {
    if (resource === "catalog") {
      if (id !== "trackfy") return json({ metas: [] });
      const search = extras.get("search")?.slice(0, 200);
      const skip = Math.max(0, Math.min(10000, Number(extras.get("skip")) || 0));
      const filter = {
        published: true,
        ...(search ? { title: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } } : {}),
      };
      const titles = await (collection as typeof catalog.movies)
        .find(filter as Filter<MovieDocument>, { limit: 100, skip: Math.floor(skip), sort: { releaseDate: -1 } })
        .toArray();
      return json({ metas: titles.map((title) => meta(title, type)) });
    }
    const parsed = id.match(/^(tt\d+|trackfy:[a-f\d]{24})(?::(\d+):(\d+))?$/i);
    const missing = resource === "stream" ? { streams: [] } : { meta: null };
    if (!parsed) return json(missing);
    const filter = {
      published: true,
      ...(parsed[1].startsWith("trackfy:") ? { _id: new ObjectId(parsed[1].slice(8)) } : { imdbId: parsed[1] }),
    };
    const title = (await (collection as typeof catalog.movies).findOne(filter as Filter<MovieDocument>)) as Title | null;
    if (!title) return json(missing);
    if (resource === "meta") {
      if (type === "movie") return json({ meta: meta(title, type) });
      const seasons = await catalog.seasons.find({ showId: title._id }, { sort: { number: 1 } }).toArray();
      const videos = (
        await Promise.all(
          seasons.map(async (season) => {
            const episodes = await catalog.episodes.find({ seasonId: season._id }, { sort: { number: 1 } }).toArray();
            return episodes.map((episode) => ({
              id: `${titleId(title)}:${season.number}:${episode.number}`,
              title: episode.title,
              season: season.number,
              episode: episode.number,
              released: episode.releaseDate?.toISOString(),
              thumbnail: episode.posterUrl,
            }));
          }),
        )
      ).flat();
      return json({ meta: { ...meta(title, type), videos } });
    }
    if (resource !== "stream") return new Response(null, { status: 404, headers: HEADERS });
    let watchId = title._id;
    if (type === "series") {
      if (!parsed[2] || !parsed[3]) return json({ streams: [] });
      const season = await catalog.seasons.findOne({ showId: title._id, number: Number(parsed[2]) });
      const episode = season && (await catalog.episodes.findOne({ seasonId: season._id, number: Number(parsed[3]) }));
      if (!episode) return json({ streams: [] });
      watchId = episode._id;
    }
    const origin = publicOrigin(request);
    const info = await getWatchInfo(watchId.toHexString());
    // Stremio plays a single URL, so video-only formats needing a separate audio player are omitted.
    const streams = info.videos.flatMap((video) =>
      getPlaybackQualities(video.formats)
        .filter((quality) => !quality.audio)
        .map((quality) => ({
          name: `Trackfy ${quality.label}`,
          description: `${info.title}\n${video.language}`,
          url: new URL(quality.video.url, origin).href,
          behaviorHints: {
            notWebReady: quality.video.protocol.startsWith("m3u8"),
            bingeGroup: `trackfy-${video.language}-${quality.label}`,
          },
        })),
    );
    return json({ streams });
  } catch {
    return json({ error: "Trackfy is temporarily unavailable" }, 503);
  }
}

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, { params }: RouteContext) {
  return handle(request, (await params).path);
}

export async function HEAD(request: NextRequest, { params }: RouteContext) {
  const response = await handle(request, (await params).path);
  return new Response(null, { status: response.status, headers: response.headers });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: HEADERS });
}
