import type { NextRequest } from "next/server";
import { apiError, jsonNoStore } from "@/src/lib/server/api-response";
import { getWatchAvailability } from "@/src/lib/video/availability";

export const runtime = "nodejs";

function positiveInteger(value: string | null): number | null {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mediaType = params.get("mediaType");
  const tmdbId = positiveInteger(params.get("tmdbId"));
  if (!tmdbId || (mediaType !== "movie" && mediaType !== "tv"))
    return apiError("INVALID_QUERY", "Parâmetros inválidos.", 400);
  if (mediaType === "movie") return jsonNoStore(await getWatchAvailability({ mediaType, tmdbId }));
  const seasonNumber = positiveInteger(params.get("season"));
  const episodeNumber = positiveInteger(params.get("episode"));
  if (!seasonNumber || !episodeNumber) return apiError("INVALID_QUERY", "Parâmetros inválidos.", 400);
  return jsonNoStore(await getWatchAvailability({ mediaType, tmdbId, seasonNumber, episodeNumber }));
}
