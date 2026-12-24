"use client";

import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import Link from "next/link";
import { translateLanguage } from "@/src/lib/video/languages";
import type { WatchAvailability } from "@/src/lib/video/availability";

type WatchButtonProps = {
  tmdbId: number;
  seasonNumber?: number;
  episodeNumber?: number;
  className: string;
};

export function WatchButton({ tmdbId, seasonNumber, episodeNumber, className }: WatchButtonProps) {
  const episode = seasonNumber !== undefined && episodeNumber !== undefined;
  const { data } = useQuery({
    queryKey: ["watch-availability", tmdbId, seasonNumber ?? null, episodeNumber ?? null],
    queryFn: async (): Promise<WatchAvailability | null> => {
      const query = new URLSearchParams({ mediaType: episode ? "tv" : "movie", tmdbId: String(tmdbId) });
      if (episode) {
        query.set("season", String(seasonNumber));
        query.set("episode", String(episodeNumber));
      }
      const response = await fetch(`/api/watch/availability?${query}`);
      if (!response.ok) throw new Error("WATCH_AVAILABILITY_FAILED");
      return response.json();
    },
    staleTime: 60_000,
  });

  if (!data) return null;
  if (data.videos.length === 1)
    return (
      <Link className={className} href={`/assistir/${data.watchId}`}>
        <Play size={16} /> <span>Assistir</span>
      </Link>
    );
  return (
    <>
      {data.videos.map((video) => (
        <Link key={video._id} className={className} href={`/assistir/${data.watchId}#${video._id}`}>
          <Play size={16} /> <span>Assistir · {translateLanguage(video.language)}</span>
        </Link>
      ))}
    </>
  );
}
