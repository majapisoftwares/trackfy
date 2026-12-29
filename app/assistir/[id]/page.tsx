import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { WatchView } from "@/components/watch-view";
import { findAuthUserBySessionToken } from "@/src/lib/auth/repository";
import { AUTH_COOKIE_NAME } from "@/src/lib/auth/session";
import { isObjectIdHex } from "@/src/lib/video/catalog";
import { getPreferredLanguage } from "@/src/lib/video/preferences";
import { isStreamingOpen } from "@/src/lib/video/streaming-origin";
import { getGrantedWatchInfo } from "@/src/lib/video/watch-access";
import { getWatchInfo, WatchTitleNotFoundError } from "@/src/lib/video/watch-info";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

const loadUser = cache(async () => {
  const token = (await cookies()).get(AUTH_COOKIE_NAME)?.value;
  return token ? findAuthUserBySessionToken(token) : null;
});

const loadWatchInfo = cache(async (id: string) => {
  if (!isObjectIdHex(id)) notFound();
  const user = isStreamingOpen() ? null : await loadUser();
  if (!isStreamingOpen() && !user) redirect("/login");
  try {
    return user ? await getGrantedWatchInfo(id, user.id) : await getWatchInfo(id);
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
  const user = await loadUser();
  const preferredLanguage = user ? await getPreferredLanguage(user.id) : null;
  return <WatchView info={info} preferredLanguage={preferredLanguage} isAuthenticated={Boolean(user)} />;
}
