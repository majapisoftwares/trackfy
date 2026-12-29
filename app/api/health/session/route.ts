import { apiError, jsonNoStore } from "@/src/lib/server/api-response";
import { isStreamingServer } from "@/src/lib/video/streaming-origin";
import { readSessionCheck } from "@/src/lib/video/streaming-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Watched from outside: anything but 200 means the YouTube login has to be made again.
export async function GET() {
  if (!isStreamingServer()) return apiError("NOT_FOUND", "Não encontrado.", 404);
  const check = await readSessionCheck();
  return jsonNoStore(check ?? { ok: false }, check?.ok ? 200 : 503);
}
