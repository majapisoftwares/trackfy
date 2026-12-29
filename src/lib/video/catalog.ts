import type { Collection, ObjectId } from "mongodb";
import { getDatabase } from "@/src/lib/server/mongodb";
import type { VideoLanguage } from "./languages";

// Collection names and fields match the original Trackfy streaming database so
// an existing catalog can be restored without conversion.
export type TitleType = "MOVIE" | "SHOW" | "EPISODE";

export type ChannelDocument = {
  _id: ObjectId;
  channelName: string;
  youtubeChannelId?: string;
  // "<brand page id>||<owner gaia id>" for brand channels; absent for the owner.
  dataSyncId?: string;
  email?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

export type VideoDocument = {
  _id: ObjectId;
  id: string;
  channelId: ObjectId;
  titleType: TitleType;
  titleId: ObjectId;
  language: VideoLanguage;
  createdAt?: Date;
  updatedAt?: Date;
};

type TitleFields = {
  title: string;
  originalTitle: string;
  originalLanguage: VideoLanguage;
  releaseDate?: Date;
  overview?: string;
  posterUrl?: string;
  backdropUrl?: string;
  tmdbId: number;
  imdbId: string;
  tags?: string[];
  published?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export type MovieDocument = TitleFields & { _id: ObjectId; videos: ObjectId[] };

export type ShowDocument = TitleFields & {
  _id: ObjectId;
  seasons: ObjectId[];
  category: "NORMAL" | "DRAMA" | "ANIME";
};

export type SeasonDocument = {
  _id: ObjectId;
  showId: ObjectId;
  title: string;
  episodes: ObjectId[];
  number: number;
  releaseDate?: Date;
  overview?: string;
  posterUrl?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

export type EpisodeDocument = {
  _id: ObjectId;
  seasonId: ObjectId;
  title: string;
  videos: ObjectId[];
  number: number;
  releaseDate?: Date;
  overview?: string;
  posterUrl?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

export type VideoCatalog = {
  channels: Collection<ChannelDocument>;
  videos: Collection<VideoDocument>;
  movies: Collection<MovieDocument>;
  shows: Collection<ShowDocument>;
  seasons: Collection<SeasonDocument>;
  episodes: Collection<EpisodeDocument>;
};

declare global {
  var _trackfyVideoIndexesPromise: Promise<unknown> | undefined;
}

export async function getVideoCatalog(): Promise<VideoCatalog> {
  const database = await getDatabase();
  const catalog: VideoCatalog = {
    channels: database.collection<ChannelDocument>("channels"),
    videos: database.collection<VideoDocument>("videos"),
    movies: database.collection<MovieDocument>("movies"),
    shows: database.collection<ShowDocument>("shows"),
    seasons: database.collection<SeasonDocument>("seasons"),
    episodes: database.collection<EpisodeDocument>("episodes"),
  };

  if (!global._trackfyVideoIndexesPromise) {
    global._trackfyVideoIndexesPromise = Promise.all([
      catalog.videos.createIndex({ id: 1 }),
      catalog.movies.createIndex({ tmdbId: 1 }),
      catalog.shows.createIndex({ tmdbId: 1 }),
      catalog.seasons.createIndex({ showId: 1, number: 1 }),
      catalog.episodes.createIndex({ seasonId: 1, number: 1 }),
    ]);
  }
  await global._trackfyVideoIndexesPromise;
  return catalog;
}

export function isObjectIdHex(value: unknown): value is string {
  return typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
}
