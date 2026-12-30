import type { NextRequest } from "next/server";
import { apiError, jsonNoStore } from "@/src/lib/server/api-response";
import { getAuthenticatedUser } from "@/src/lib/auth/session";
import { readStreamingAccess } from "@/src/lib/video/access";
import { allowsUser } from "@/src/lib/video/access-rules";
import { getWatchAvailability } from "@/src/lib/video/availability";
import { isStreamingOpen } from "@/src/lib/video/streaming-origin";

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
  let allowed: string[] | undefined;
  if (!isStreamingOpen()) {
    const user = await getAuthenticatedUser(request);
    if (!user) return jsonNoStore(null);
    const access = await readStreamingAccess();
    if (!allowsUser(access, user.id)) return jsonNoStore(null);
    allowed = access.videoIds;
  }
  if (mediaType === "movie") return jsonNoStore(await getWatchAvailability({ mediaType, tmdbId }, allowed));
  const seasonNumber = positiveInteger(params.get("season"));
  const episodeNumber = positiveInteger(params.get("episode"));
  if (!seasonNumber || !episodeNumber) return apiError("INVALID_QUERY", "Parâmetros inválidos.", 400);
  return jsonNoStore(await getWatchAvailability({ mediaType, tmdbId, seasonNumber, episodeNumber }, allowed));
}
