import { logger } from "@/src/lib/server/logger";
import { createStreamingGrant, readStreamingAccess } from "./access";
import { allowsUser } from "./access-rules";
import { getVideoCatalog } from "./catalog";
import { streamingOrigin } from "./streaming-origin";
import { findWatchTitle, WatchTitleNotFoundError, type WatchInfo } from "./watch-info";

/** What an account may watch of a title, played from the streaming server. */
export async function getGrantedWatchInfo(id: string, userId: string): Promise<WatchInfo> {
  const [title, access] = await Promise.all([findWatchTitle(id), readStreamingAccess()]);
  if (!allowsUser(access, userId)) throw new WatchTitleNotFoundError();
  const { videos } = await getVideoCatalog();
  const allowed = await videos
    .find({ _id: { $in: title.videos }, id: { $in: access.videoIds } }, { projection: { _id: 1 } })
    .toArray();
  if (!allowed.length) throw new WatchTitleNotFoundError();

  const grant = await createStreamingGrant({ userId, titleId: id, videoIds: allowed.map((video) => video._id.toHexString()) });
  try {
    const response = await fetch(`${streamingOrigin()}/api/stream/${id}`, {
      headers: { Authorization: `Bearer ${grant}` },
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Streaming server answered ${response.status}`);
    return (await response.json()) as WatchInfo;
  } catch (error) {
    // Without videos the page shows the player's own "unavailable" message.
    logger.error({ titleId: id, error: error instanceof Error ? error.message : "Error" }, "Servidor de streaming indisponível");
    return { ...title, videos: [] };
  }
}
