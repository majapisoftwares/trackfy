import type { NextConfig } from "next";
import { isStreamingServer, streamingOrigin } from "./src/lib/video/streaming-origin";

const isProduction = process.env.NODE_ENV === "production";
const videoSource = streamingOrigin() ? ` ${streamingOrigin()}` : "";
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  `img-src 'self' data: https://image.tmdb.org https://cdn.myanimelist.net https://media.rawg.io https://cdn.simpleicons.org${videoSource}`,
  `script-src 'self' 'unsafe-inline' https://www.gstatic.com${isProduction ? "" : " http://www.gstatic.com"}${isProduction ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  // hls.js plays through MediaSource blob URLs and may run its demuxer in a blob worker.
  `media-src 'self' blob:${videoSource}`,
  "worker-src 'self' blob:",
  `connect-src 'self' https://api.jikan.moe${videoSource}`,
  "frame-src https://www.youtube-nocookie.com",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Both resolve executables (yt-dlp, Chromium) relative to their install folders.
  serverExternalPackages: ["youtube-dl-exec", "playwright"],
  async rewrites() {
    if (!isStreamingServer()) return [];
    // The streaming server runs this same app but answers only for the video.
    return {
      beforeFiles: [{ source: "/:path((?!api/(?:health|media|stream)(?:/|$)).*)", destination: "/api/unavailable" }],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          ...(isProduction
            ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
            : []),
        ],
      },
    ];
  },
  images: {
    qualities: [95, 100],
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "image.tmdb.org",
        pathname: "/t/p/**",
      },
      {
        protocol: "https",
        hostname: "cdn.myanimelist.net",
        pathname: "/images/**",
      },
      {
        protocol: "https",
        hostname: "media.rawg.io",
        pathname: "/media/**",
      },
    ],
  },
};

export default nextConfig;
