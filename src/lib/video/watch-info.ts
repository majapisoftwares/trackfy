import { copyFile, mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ObjectId } from "mongodb";
import { logger } from "@/src/lib/server/logger";
import { getVideoCatalog, type TitleType } from "./catalog";
import { ExtractionCache } from "./extraction-cache";
import type { VideoLanguage } from "./languages";
import { mediaUrl } from "./media-url";
import type { PlaybackFormat } from "./playback-qualities";
import { keepRotatedCookies, youtubeCookieFile, youtubeExtractorArgs } from "./youtube/cookie-file";
import { ytDlp } from "./youtube/yt-dlp";

type YtFormat = Omit<PlaybackFormat, "url"> & {
  url?: string;
  rows?: number;
  columns?: number;
  fragments?: { url: string; duration: number }[];
};
type YtResponse = {
  formats?: YtFormat[];
  subtitles?: Record<string, { ext: string; url: string; name?: string }[]>;
};

export type Storyboard = {
  width: number;
  height: number;
  rows: number;
  columns: number;
  sheets: { url: string; duration: number }[];
};

export type WatchVideo = {
  _id: string;
  id: string;
  channelId: string;
  language: VideoLanguage;
  formats: PlaybackFormat[];
  subtitle?: string;
  storyboard?: Storyboard;
};

export type WatchInfo = {
  _id: string;
  type: TitleType;
  title: string;
  showId?: string;
  videos: WatchVideo[];
};

export class WatchTitleNotFoundError extends Error {}

// Reuse signed formats briefly instead of refreshing the YouTube session for
// every navigation. Replacing the cookie export automatically invalidates it.
const cacheGlobal = globalThis as typeof globalThis & {
  trackfyExtractionCache?: ExtractionCache<YtResponse>;
};
const extractedVideos = (cacheGlobal.trackfyExtractionCache ||= new ExtractionCache<YtResponse>());

const FORMAT_FIELDS = [
  "format_id",
  "format_note",
  "height",
  "width",
  "fps",
  "ext",
  "protocol",
  "vcodec",
  "acodec",
  "tbr",
  "abr",
  "filesize_approx",
  "filesize",
] as const;

export async function extract(videoId: string, extractorArgs: string | undefined): Promise<YtResponse> {
  const cookieFile = youtubeCookieFile();
  const cookieDirectory = await mkdtemp(path.join(os.tmpdir(), "trackfy-cookies-"));
  try {
    // yt-dlp rewrites the cookie file it reads, so it gets a copy; the rotated
    // login is saved back only after a successful extraction.
    const temporaryCookies = path.join(cookieDirectory, "cookies.txt");
    let cookies: string | undefined;
    let savedMtime = 0;
    try {
      savedMtime = (await stat(cookieFile)).mtimeMs;
      await copyFile(cookieFile, temporaryCookies);
      cookies = temporaryCookies;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const info = (await ytDlp(
      `https://www.youtube.com/watch?v=${videoId}`,
      {
        dumpJson: true,
        noWarnings: true,
        ...(cookies ? { cookies } : {}),
        ...(extractorArgs ? { extractorArgs } : {}),
        jsRuntimes: `node:${process.execPath}`,
      } as Parameters<typeof ytDlp>[1],
      { windowsHide: true } as Parameters<typeof ytDlp>[2],
    )) as unknown as YtResponse;
    if (!info.formats?.length) throw new Error("No playable formats extracted");
    if (cookies) await keepRotatedCookies(cookies, cookieFile, savedMtime);
    return info;
  } finally {
    if (path.dirname(cookieDirectory) === path.resolve(os.tmpdir()))
      await rm(cookieDirectory, { recursive: true, force: true });
  }
}

function pad(value: number) {
  return value.toString().padStart(2, "0");
}

export async function findWatchTitle(id: string): Promise<Omit<WatchInfo, "videos"> & { videos: ObjectId[] }> {
  const catalog = await getVideoCatalog();
  const _id = new ObjectId(id);

  const movie = await catalog.movies.findOne({ _id }, { projection: { videos: 1, title: 1 } });
  if (movie) return { _id: id, type: "MOVIE" as const, title: movie.title, videos: movie.videos };

  const episode = await catalog.episodes.findOne(
    { _id },
    { projection: { videos: 1, title: 1, seasonId: 1, number: 1 } },
  );
  if (!episode || typeof episode.number !== "number") throw new WatchTitleNotFoundError();
  const season = await catalog.seasons.findOne(
    { _id: episode.seasonId },
    { projection: { showId: 1, number: 1 } },
  );
  if (!season || typeof season.number !== "number") throw new WatchTitleNotFoundError();
  const show = await catalog.shows.findOne(
    { _id: season.showId, published: true },
    { projection: { title: 1 } },
  );
  if (!show) throw new WatchTitleNotFoundError();
  return {
    _id: id,
    type: "EPISODE" as const,
    title: `${show.title} S${pad(season.number)}E${pad(episode.number)}${episode.title ? ` ${episode.title}` : ""}`,
    showId: show._id.toHexString(),
    videos: episode.videos,
  };
}

type PlaybackAccess = { origin: string; grant: string; videoIds: string[] };

export async function getWatchInfo(id: string, access?: PlaybackAccess): Promise<WatchInfo> {
  const title = await findWatchTitle(id);
  const catalog = await getVideoCatalog();
  const allowed = access ? title.videos.filter((video) => access.videoIds.includes(video.toHexString())) : title.videos;

  const videos = await catalog.videos
    .find({ _id: { $in: allowed } }, { projection: { channelId: 1, id: 1, language: 1 } })
    .toArray();

  const watchVideos = await Promise.all(
    videos.map(async (video): Promise<WatchVideo> => {
      const channel = await catalog.channels.findOne({ _id: video.channelId });
      if (!channel) throw new Error(`Channel ${video.channelId} not found`);

      let formats: YtFormat[] = [];
      let subtitle: string | undefined;
      try {
        const cookieVersion = await stat(youtubeCookieFile())
          .then((file) => Math.floor(file.mtimeMs))
          .catch(() => 0);
        const info = await extractedVideos.get(
          `${video.id}:${video.channelId}:${cookieVersion}`,
          () => extract(video.id, youtubeExtractorArgs(channel)),
        );
        formats = info.formats ?? [];
        const languages = Object.keys(info.subtitles ?? {});
        const subtitleUrl = languages.length
          ? info.subtitles?.[languages[0]]?.find((s) => s.ext === "vtt")?.url
          : undefined;
        if (subtitleUrl) subtitle = mediaUrl(video._id.toHexString(), subtitleUrl, access);
      } catch (error) {
        logger.error(
          {
            videoId: video.id,
            channel: channel.channelName,
            error: error instanceof Error ? error.name : "ExtractionError",
          },
          "Não foi possível extrair os formatos do vídeo",
        );
      }

      const proxied = (url: string) => mediaUrl(video._id.toHexString(), url, access);
      // YouTube serves seek previews as sprite sheets listed as "sb*" formats without a url.
      const sprite = formats
        .filter((format) => format.format_id.startsWith("sb") && format.fragments?.length && format.rows && format.columns)
        .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
      const storyboard: Storyboard | undefined = sprite
        ? {
            width: sprite.width ?? 0,
            height: sprite.height ?? 0,
            rows: sprite.rows ?? 0,
            columns: sprite.columns ?? 0,
            sheets: (sprite.fragments ?? []).map((fragment) => ({ url: proxied(fragment.url), duration: fragment.duration })),
          }
        : undefined;

      return {
        _id: video._id.toHexString(),
        id: video.id,
        storyboard,
        channelId: video.channelId.toHexString(),
        language: video.language,
        subtitle,
        formats: formats
          .filter((format): format is YtFormat & { url: string } => Boolean(format.url))
          .map((format) => ({
            ...(Object.fromEntries(
              FORMAT_FIELDS.filter((field) => format[field] !== undefined).map((field) => [field, format[field]]),
            ) as Omit<PlaybackFormat, "url">),
            url: proxied(format.url),
          })),
      };
    }),
  );

  return { ...title, videos: watchVideos };
}
