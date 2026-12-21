import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { WatchView } from "@/components/watch-view";
import { findAuthUserBySessionToken } from "@/src/lib/auth/repository";
import { AUTH_COOKIE_NAME } from "@/src/lib/auth/session";
import { isObjectIdHex } from "@/src/lib/video/catalog";
import { getPreferredLanguage } from "@/src/lib/video/preferences";
import { getWatchInfo, WatchTitleNotFoundError } from "@/src/lib/video/watch-info";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

const loadWatchInfo = cache(async (id: string) => {
  if (!isObjectIdHex(id)) notFound();
  try {
    return await getWatchInfo(id);
  } catch (error) {
    if (error instanceof WatchTitleNotFoundError) notFound();
    throw error;
  }
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const info = await loadWatchInfo((await params).id);
  return { title: `${info.title} — Trackfy` };
}

export default async function WatchPage({ params }: PageProps) {
  const info = await loadWatchInfo((await params).id);
  const token = (await cookies()).get(AUTH_COOKIE_NAME)?.value;
  const user = token ? await findAuthUserBySessionToken(token) : null;
  const preferredLanguage = user ? await getPreferredLanguage(user.id) : null;
  return <WatchView info={info} preferredLanguage={preferredLanguage} isAuthenticated={Boolean(user)} />;
}
