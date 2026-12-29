import { jsonNoStore } from "@/src/lib/server/api-response";

export const dynamic = "force-dynamic";

export function GET() {
  return jsonNoStore({ ok: true });
}
