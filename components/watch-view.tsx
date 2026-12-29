"use client";

import { useEffect, useState } from "react";
import type { VideoLanguage } from "@/src/lib/video/languages";
import type { WatchInfo } from "@/src/lib/video/watch-info";
import { WatchPlayer } from "./watch-player";

type WatchViewProps = {
  info: WatchInfo;
  preferredLanguage: VideoLanguage | null;
  isAuthenticated: boolean;
};

function readHash() {
  return typeof window === "undefined" ? "" : window.location.hash.slice(1);
}

export function WatchView({ info, preferredLanguage, isAuthenticated }: WatchViewProps) {
  const [hash, setHash] = useState("");

  useEffect(() => {
    const update = () => setHash(readHash());
    update();
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);

  const videoFromHash = hash ? info.videos.find((video) => video._id === hash) : undefined;
  const videoFromPreference = preferredLanguage
    ? info.videos.find((video) => video.language === preferredLanguage)
    : undefined;
  const video = videoFromHash || videoFromPreference || info.videos[0];

  useEffect(() => {
    // Anonymous playback has no account preferences to update.
    if (!videoFromHash || !isAuthenticated) return;
    void fetch("/api/watch/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferredLanguage: videoFromHash.language }),
    }).catch(() => undefined);
  }, [videoFromHash, isAuthenticated]);

  if (!video) return <WatchPlayer key="none" videoId="" title={info.title} formats={[]} />;
  return <WatchPlayer key={video._id} videoId={video.id} title={info.title} formats={video.formats} subtitle={video.subtitle} storyboard={video.storyboard} />;
}
