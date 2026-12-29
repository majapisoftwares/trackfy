import type { NextRequest } from "next/server";
import { apiError, jsonNoStore } from "@/src/lib/server/api-response";
import { readGrant } from "@/src/lib/video/access";
import { grantAllows } from "@/src/lib/video/access-rules";
import { isStreamingServer, streamingOrigin } from "@/src/lib/video/streaming-origin";
import { getWatchInfo, WatchTitleNotFoundError } from "@/src/lib/video/watch-info";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isStreamingServer()) return apiError("NOT_FOUND", "Não encontrado.", 404);
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? null;
  const { grant, access } = await readGrant(token);
  if (!token || !grant || !grantAllows(grant, access, { titleId: id }))
    return apiError("FORBIDDEN", "Acesso não liberado.", 403);
  try {
    return jsonNoStore(await getWatchInfo(id, { origin: streamingOrigin(), grant: token, videoIds: grant.videoIds }));
  } catch (error) {
    if (error instanceof WatchTitleNotFoundError) return apiError("NOT_FOUND", "Não encontrado.", 404);
    throw error;
  }
}
