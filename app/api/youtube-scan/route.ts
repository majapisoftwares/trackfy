import type { NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/src/lib/auth/session";
import { apiError, jsonNoStore } from "@/src/lib/server/api-response";
import { requireSameOrigin } from "@/src/lib/server/csrf";
import { isObjectIdHex } from "@/src/lib/video/catalog";
import { listScanChannels, readScan, scanAllChannels, startChannelScan } from "@/src/lib/video/youtube/scan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  return user?.isAdmin ? null : apiError("FORBIDDEN", "Acesso restrito a administradores.", 403);
}

export async function GET(request: NextRequest) {
  const forbidden = await requireAdmin(request);
  if (forbidden) return forbidden;
  const params = request.nextUrl.searchParams;
  if (params.get("channels") === "1") return jsonNoStore(await listScanChannels());
  const id = params.get("id") ?? undefined;
  const channelId = params.get("channelId") ?? undefined;
  if ((id && !isObjectIdHex(id)) || (channelId && !isObjectIdHex(channelId)))
    return apiError("INVALID_QUERY", "Parâmetros inválidos.", 400);
  return jsonNoStore(await readScan({ id, channelId }));
}

export async function POST(request: NextRequest) {
  const crossOrigin = requireSameOrigin(request);
  if (crossOrigin) return crossOrigin;
  const forbidden = await requireAdmin(request);
  if (forbidden) return forbidden;
  const body = (await request.json().catch(() => null)) as {
    channelId?: unknown;
    all?: unknown;
    reimport?: unknown;
  } | null;
  if (body?.all === true) return jsonNoStore(await scanAllChannels(), 202);
  if (!isObjectIdHex(body?.channelId)) return apiError("INVALID_CHANNEL", "Canal inválido.", 400);
  const result = await startChannelScan(body.channelId, body.reimport === true);
  if (result.status === "not_found") return apiError("NOT_FOUND", "Canal ou varredura não encontrada.", 404);
  return jsonNoStore(result.scan, 202);
}
