import { getVideoCatalog } from "./catalog";
import type { VideoLanguage } from "./languages";

export type WatchAvailability = {
  watchId: string;
  videos: { _id: string; language: VideoLanguage }[];
};

type AvailabilityQuery =
  | { mediaType: "movie"; tmdbId: number }
  | { mediaType: "tv"; tmdbId: number; seasonNumber: number; episodeNumber: number };

export async function getWatchAvailability(
  query: AvailabilityQuery,
  allowedVideoIds?: string[],
): Promise<WatchAvailability | null> {
  const catalog = await getVideoCatalog();
  let title: { _id: { toHexString(): string }; videos: import("mongodb").ObjectId[] } | null = null;

  if (query.mediaType === "movie") {
    title = await catalog.movies.findOne({ tmdbId: query.tmdbId, published: true }, { projection: { videos: 1 } });
  } else {
    const show = await catalog.shows.findOne({ tmdbId: query.tmdbId, published: true }, { projection: { _id: 1 } });
    const season = show && (await catalog.seasons.findOne({ showId: show._id, number: query.seasonNumber }));
    title = season
      ? await catalog.episodes.findOne(
          { seasonId: season._id, number: query.episodeNumber },
          { projection: { videos: 1 } },
        )
      : null;
  }
  if (!title?.videos.length) return null;

  const videos = await catalog.videos
    .find({ _id: { $in: title.videos }, ...(allowedVideoIds ? { id: { $in: allowedVideoIds } } : {}) }, { projection: { language: 1 } })
    .toArray();
  if (!videos.length) return null;
  return {
    watchId: title._id.toHexString(),
    videos: videos.map((video) => ({ _id: video._id.toHexString(), language: video.language })),
  };
}
