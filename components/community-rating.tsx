"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { Star } from "lucide-react";
import type { MediaType } from "@/src/lib/tmdb/types";

export function CommunityRating({
  mediaType,
  mediaId,
}: {
  mediaType: MediaType;
  mediaId: number;
}) {
  const { data } = useQuery({
    queryKey: ["community-rating", mediaType, mediaId],
    queryFn: async () => {
      const response = await fetch(`/api/ratings/${mediaType}/${mediaId}`);
      if (!response.ok) throw new Error("COMMUNITY_RATING_FAILED");
      return (await response.json()) as { rating: { average: number | null; count: number } };
    },
  });

  if (data?.rating.average == null || data.rating.count === 0) return null;

  return (
    <>
      <i className="community-rating-divider" aria-hidden="true" />
      <span className="community-rating" aria-label={`Nota média da comunidade: ${data.rating.average.toFixed(1)} de 5, com ${data.rating.count} avaliações`}>
        <Image src="/assets/logo-mark.svg" alt="" width={17} height={20} />
        <strong>{data.rating.average.toFixed(1)}/5</strong>
        <Star aria-hidden="true" size={16} fill="currentColor" />
      </span>
    </>
  );
}
