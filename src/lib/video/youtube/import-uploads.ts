import type { ObjectId } from "mongodb";
import { tmdbFetch } from "@/src/lib/tmdb/client";
import { getVideoCatalog } from "../catalog";
import { convertTmdbLanguage } from "../languages";
import { matchTitle, rankTitles } from "./match-title";
import type { parseUploadTitle } from "./parse-upload-title";

export type ImportRow = {
  videoId: string;
  title: string;
  duration?: string;
  visibility: string;
  restriction: string;
  suggestion: ReturnType<typeof parseUploadTitle>;
  linked: boolean;
  importStatus?: "linked" | "imported" | "unidentified" | "failed";
  catalogTitle?: string;
  reason?: string;
};

type SearchPage<T> = { results: T[] };
type MovieResult = { id: number; title: string; original_title: string; release_date?: string; vote_count: number };
type ShowResult = { id: number; name: string; original_name: string; first_air_date?: string; vote_count: number };
type MovieDetails = {
  imdb_id: string | null;
  title: string;
  original_title: string;
  original_language: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
};
type ShowDetails = {
  name: string;
  original_name: string;
  original_language: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date: string;
  seasons: { season_number: number; episode_count: number }[];
};
type SeasonDetails = {
  season_number: number;
  name: string;
  episodes?: { episode_number: number; name: string; overview: string; air_date: string; still_path: string | null }[];
};

const tmdb = <T>(endpoint: string, query?: Record<string, string>) =>
  tmdbFetch<T>(endpoint, { query, cache: "no-store" });

export async function importUploads(
  rows: ImportRow[],
  channelId: ObjectId,
  progress: (done: number) => Promise<void>,
) {
  const catalog = await getVideoCatalog();
  const cache = new Map<string, Promise<unknown>>();
  const cached = <T>(key: string, request: () => Promise<T>): Promise<T> => {
    if (!cache.has(key)) cache.set(key, request());
    return cache.get(key) as Promise<T>;
  };
  // Metadata requests run concurrently; catalog writes are serialized so
  // translated titles and alternate audio versions cannot create duplicates.
  let writes = Promise.resolve();
  const write = <T>(operation: () => Promise<T>) => {
    const result = writes.then(operation);
    writes = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
  const image = (value: string | null) => (value ? `https://image.tmdb.org/t/p/original${value}` : undefined);
  const date = (value: string) => (value && Number.isFinite(Date.parse(value)) ? new Date(value) : undefined);
  const now = () => new Date();
  let cursor = 0;
  let completed = 0;

  // Resolves uploader numbering to TMDB's: exact season/episode, a spin-off's
  // only season (e.g. "Dexter: New Blood S09"), or absolute episode numbers.
  async function findEpisode(tmdbId: number, seasonNumber: number | undefined, episodeNumber: number) {
    const details = await cached(`show:${tmdbId}`, () => tmdb<ShowDetails>(`/tv/${tmdbId}`));
    const seasons = details.seasons
      .filter((season) => season.season_number > 0)
      .sort((a, b) => a.season_number - b.season_number);
    const getSeason = (number: number) =>
      cached(`season:${tmdbId}:${number}`, () => tmdb<SeasonDetails>(`/tv/${tmdbId}/season/${number}`)).catch(
        () => undefined,
      );
    const lookup = async (
      number: number,
      match: (episode: { episode_number: number }, index: number) => boolean,
    ) => {
      const seasonData = await getSeason(number);
      const episodeData = seasonData?.episodes?.find(match);
      return seasonData && episodeData ? { details, seasonData, episodeData } : undefined;
    };
    if (!episodeNumber) return undefined;
    const hasSeason =
      seasonNumber !== undefined && details.seasons.some((season) => season.season_number === seasonNumber);
    if (hasSeason) {
      const exact = await lookup(seasonNumber as number, (episode) => episode.episode_number === episodeNumber);
      if (exact) return exact;
    } else if (seasonNumber !== undefined && seasons.length === 1) {
      return lookup(seasons[0].season_number, (episode) => episode.episode_number === episodeNumber);
    }
    let before = 0;
    for (const season of seasons) {
      if (episodeNumber <= before + season.episode_count)
        // Absolute numbers never point back to an earlier season (Friends S06E24 is not S01E24).
        return seasonNumber !== undefined && season.season_number < seasonNumber
          ? undefined
          : lookup(
              season.season_number,
              (episode, index) => episode.episode_number === episodeNumber || index === episodeNumber - before - 1,
            );
      before += season.episode_count;
    }
    return undefined;
  }

  async function processRow(row: ImportRow) {
    const existingVideo = await catalog.videos.findOne({ id: row.videoId });
    if (existingVideo) {
      row.linked = true;
      row.importStatus = "linked";
      return;
    }
    const parsed = row.suggestion;
    if (!parsed.title || /^\d+:\d{2}(?::\d{2})?$/.test(parsed.title)) {
      row.importStatus = "unidentified";
      return;
    }
    // TMDB answers in pt-BR; English names ("Squid Game", "Train to Busan") need a second lookup.
    const movieCandidates = (query: string) =>
      Promise.all(
        ["pt-BR", "en-US"].map((language) =>
          cached(`movie:${language}:${query}`, () =>
            tmdb<SearchPage<MovieResult>>("/search/movie", { query, language }),
          ),
        ),
      ).then((pages) =>
        pages.flatMap((page) =>
          page.results.map((item) => ({
            id: item.id,
            names: [item.title, item.original_title],
            year: Number(item.release_date?.slice(0, 4)) || undefined,
            votes: item.vote_count,
          })),
        ),
      );
    const showCandidates = (query: string) =>
      Promise.all(
        ["pt-BR", "en-US"].map((language) =>
          cached(`show:${language}:${query}`, () => tmdb<SearchPage<ShowResult>>("/search/tv", { query, language })),
        ),
      ).then((pages) =>
        pages.flatMap((page) =>
          page.results.map((item) => ({
            id: item.id,
            names: [item.name, item.original_name],
            year: Number(item.first_air_date?.slice(0, 4)) || undefined,
            votes: item.vote_count,
          })),
        ),
      );
    let series = parsed.kind === "episode";
    let seriesTitle = parsed.title;
    let requestedSeason = parsed.season;
    let episodeNumber = parsed.episode || 0;
    const candidates = series ? await showCandidates(parsed.title) : await movieCandidates(parsed.title);
    // Sequels ("Gato de Botas 2" -> "Gato de Botas 2: O Último Pedido") are near
    // movie matches; only names with no movie resemblance become episode guesses.
    if (
      !series &&
      !matchTitle(parsed.title, parsed.year, candidates) &&
      parsed.seriesGuess &&
      !rankTitles(parsed.title, parsed.year, candidates, 0.8).length
    ) {
      series = true;
      seriesTitle = parsed.seriesGuess.title;
      requestedSeason = undefined;
      episodeNumber = parsed.seriesGuess.episode;
    }
    if (!series) {
      const tmdbId =
        matchTitle(parsed.title, parsed.year, candidates) ??
        (parsed.seriesGuess ? matchTitle(parsed.title, parsed.year, candidates, 0.8) : undefined);
      if (!tmdbId) {
        row.importStatus = "unidentified";
        row.reason = "Sem correspondência inequívoca";
        return;
      }
      const details = await cached(`movie:${tmdbId}`, () => tmdb<MovieDetails>(`/movie/${tmdbId}`));
      const originalLanguage = convertTmdbLanguage(details.original_language) || "UNKNOWN";
      const language = parsed.audio === "dubbed" ? "PORTUGUESE" : originalLanguage;
      await write(async () => {
        let movie = await catalog.movies.findOne({ tmdbId });
        if (!movie) {
          const document = {
            tmdbId,
            imdbId: details.imdb_id || "",
            title: details.title,
            originalTitle: details.original_title,
            originalLanguage,
            overview: details.overview,
            posterUrl: image(details.poster_path),
            backdropUrl: image(details.backdrop_path),
            releaseDate: date(details.release_date),
            tags: [],
            videos: [],
            published: true,
            createdAt: now(),
            updatedAt: now(),
          };
          const { insertedId } = await catalog.movies.insertOne(document as never);
          movie = { ...document, _id: insertedId };
        }
        let video = await catalog.videos.findOne({ id: row.videoId });
        if (!video) {
          const document = {
            id: row.videoId,
            channelId,
            titleId: movie._id,
            titleType: "MOVIE" as const,
            language,
            createdAt: now(),
            updatedAt: now(),
          };
          const { insertedId } = await catalog.videos.insertOne(document as never);
          video = { ...document, _id: insertedId };
        }
        await catalog.movies.updateOne({ _id: movie._id }, { $addToSet: { videos: video._id } });
        row.catalogTitle = movie.title;
      });
    } else {
      // Same-name shows (remakes, live-action adaptations) are tried by votes;
      // the first one that actually has the requested episode wins.
      // Prefix matches ("Demon Slayer" for "Demon Slayer: Kimetsu no Yaiba") are
      // accepted for series because the episode lookup must also succeed.
      const tied = rankTitles(
        seriesTitle,
        parsed.year,
        seriesTitle === parsed.title && parsed.kind === "episode" ? candidates : await showCandidates(seriesTitle),
        0.8,
      );
      if (!tied.length) {
        row.importStatus = "unidentified";
        row.reason = "Sem correspondência inequívoca";
        return;
      }
      let resolved: Awaited<ReturnType<typeof findEpisode>> | undefined;
      let tmdbId = 0;
      for (const candidate of tied.slice(0, 4)) {
        resolved = await findEpisode(candidate.id, requestedSeason, episodeNumber);
        if (resolved) {
          tmdbId = candidate.id;
          break;
        }
      }
      if (!resolved) {
        row.importStatus = "unidentified";
        row.reason = "Episódio não encontrado";
        return;
      }
      const { details, seasonData, episodeData } = resolved;
      const seasonNumber = seasonData.season_number;
      const external = await cached(`show-imdb:${tmdbId}`, () =>
        tmdb<{ imdb_id: string | null }>(`/tv/${tmdbId}/external_ids`),
      );
      const originalLanguage = convertTmdbLanguage(details.original_language) || "UNKNOWN";
      const language = parsed.audio === "dubbed" ? "PORTUGUESE" : originalLanguage;
      await write(async () => {
        let show = await catalog.shows.findOne({ tmdbId });
        if (!show) {
          const document = {
            tmdbId,
            imdbId: external.imdb_id || "",
            title: details.name,
            originalTitle: details.original_name,
            originalLanguage,
            overview: details.overview,
            posterUrl: image(details.poster_path),
            backdropUrl: image(details.backdrop_path),
            releaseDate: date(details.first_air_date),
            tags: [],
            seasons: [],
            category: "NORMAL" as const,
            published: true,
            createdAt: now(),
            updatedAt: now(),
          };
          const { insertedId } = await catalog.shows.insertOne(document as never);
          show = { ...document, _id: insertedId };
        }
        let season = await catalog.seasons.findOne({ showId: show._id, number: seasonNumber });
        if (!season) {
          const document = {
            showId: show._id,
            number: seasonNumber,
            title: seasonData.name,
            episodes: [],
            createdAt: now(),
            updatedAt: now(),
          };
          const { insertedId } = await catalog.seasons.insertOne(document as never);
          season = { ...document, _id: insertedId };
        }
        await catalog.shows.updateOne({ _id: show._id }, { $addToSet: { seasons: season._id } });
        let episode = await catalog.episodes.findOne({ seasonId: season._id, number: episodeData.episode_number });
        if (!episode) {
          const document = {
            seasonId: season._id,
            number: episodeData.episode_number,
            title: episodeData.name,
            overview: episodeData.overview,
            releaseDate: date(episodeData.air_date),
            videos: [],
            posterUrl: image(episodeData.still_path),
            createdAt: now(),
            updatedAt: now(),
          };
          const { insertedId } = await catalog.episodes.insertOne(document as never);
          episode = { ...document, _id: insertedId };
        }
        await catalog.seasons.updateOne({ _id: season._id }, { $addToSet: { episodes: episode._id } });
        let video = await catalog.videos.findOne({ id: row.videoId });
        if (!video) {
          const document = {
            id: row.videoId,
            channelId,
            titleId: episode._id,
            // The original importer stored episode videos with the SHOW title type.
            titleType: "SHOW" as const,
            language,
            createdAt: now(),
            updatedAt: now(),
          };
          const { insertedId } = await catalog.videos.insertOne(document as never);
          video = { ...document, _id: insertedId };
        }
        await catalog.episodes.updateOne({ _id: episode._id }, { $addToSet: { videos: video._id } });
        row.catalogTitle = `${show.title} S${seasonNumber}E${episodeData.episode_number}`;
      });
    }
    row.linked = true;
    row.importStatus = "imported";
  }

  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (cursor < rows.length) {
        const row = rows[cursor++];
        try {
          await processRow(row);
        } catch (error) {
          console.error(
            `YouTube import failed for ${row.videoId}`,
            error instanceof Error ? error.message : error,
          );
          row.importStatus = "failed";
          row.reason = "Falha ao consultar ou salvar metadados";
        }
        completed++;
        if (completed % 25 === 0 || completed === rows.length) await progress(completed);
      }
    }),
  );
  return rows;
}
