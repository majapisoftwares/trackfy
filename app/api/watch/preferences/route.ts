import type { NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/src/lib/auth/session";
import { apiError, jsonNoStore } from "@/src/lib/server/api-response";
import { requireSameOrigin } from "@/src/lib/server/csrf";
import { isVideoLanguage } from "@/src/lib/video/languages";
import { setPreferredLanguage } from "@/src/lib/video/preferences";

export const runtime = "nodejs";

export async function PATCH(request: NextRequest) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const user = await getAuthenticatedUser(request);
  if (!user) return apiError("UNAUTHENTICATED", "Entre na sua conta para salvar preferências.", 401);
  const body = (await request.json().catch(() => null)) as { preferredLanguage?: unknown } | null;
  if (!isVideoLanguage(body?.preferredLanguage))
    return apiError("INVALID_LANGUAGE", "Idioma inválido.", 400);
  await setPreferredLanguage(user.id, body.preferredLanguage);
  return jsonNoStore({ preferredLanguage: body.preferredLanguage });
}
