"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { WatchVideo } from "@/src/lib/video/watch-info";
import { getPlaybackQualities } from "@/src/lib/video/playback-qualities";

type WatchPlayerProps = {
  videoId: string;
  formats: WatchVideo["formats"];
  subtitle?: string;
};

function UnavailableAlert() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div role="alert" className="w-full max-w-md rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-stone-100">
        <p className="font-semibold">Este vídeo está indisponível no momento</p>
        <p className="mt-1 text-sm text-stone-300">Tente novamente mais tarde.</p>
        <Link href="/" className="mt-4 inline-block text-sm font-semibold text-red-300 hover:text-red-200">
          Voltar para o início
        </Link>
      </div>
    </div>
  );
}

export function WatchPlayer({ videoId, formats, subtitle }: WatchPlayerProps) {
  const qualities = useMemo(() => getPlaybackQualities(formats), [formats]);
  const [selectedId, setSelectedId] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const selected = qualities.find((quality) => quality.id === selectedId) || qualities[0];
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const resume = useRef({ time: 0, paused: false });

  const syncAudio = () => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video) return;
    resume.current = { time: video.currentTime, paused: video.paused };
    if (!audio || !selected?.audio) return;
    audio.muted = video.muted;
    audio.volume = video.volume;
    audio.playbackRate = video.playbackRate;
    if (audio.readyState && Math.abs(audio.currentTime - video.currentTime) > 0.25)
      audio.currentTime = video.currentTime;
    if (video.paused) audio.pause();
    // A pause or reload right after play() rejects with AbortError; that is not a playback failure.
    else if (audio.paused)
      void audio.play().catch((error: Error) => {
        if (error.name === "AbortError") return;
        // The video track has no sound, so the browser lets it autoplay while blocking this
        // audio element until the viewer interacts; stop the picture instead of playing it mute.
        if (error.name === "NotAllowedError") video.pause();
        else setFailed(true);
      });
  };

  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video || !selected) return;
    const previous = { ...resume.current };
    let cancelled = false;
    let hls: import("hls.js").default | undefined;
    setFailed(false);
    const restore = () => {
      if (previous.time > 0)
        video.currentTime = Math.min(
          previous.time,
          Number.isFinite(video.duration) ? video.duration - 0.01 : previous.time,
        );
      if (!previous.paused)
        void video.play().catch((error: Error) => {
          if (error.name !== "NotAllowedError" && error.name !== "AbortError" && !cancelled) setFailed(true);
        });
    };
    video.addEventListener("loadedmetadata", restore, { once: true });
    if (audio) {
      audio.pause();
      if (selected.audio) audio.src = selected.audio.url;
      else audio.removeAttribute("src");
      audio.load();
    }
    if (selected.video.protocol.startsWith("m3u8")) {
      video.removeAttribute("src");
      video.load();
      void import("hls.js")
        .then(({ default: Hls }) => {
          if (cancelled) return;
          if (!Hls.isSupported()) {
            if (video.canPlayType("application/vnd.apple.mpegurl")) {
              video.src = selected.video.url;
              video.load();
            } else setFailed(true);
            return;
          }
          hls = new Hls({ startPosition: previous.time, maxBufferLength: 20 });
          hls.on(Hls.Events.ERROR, (_, data) => {
            if (data.fatal && !cancelled) setFailed(true);
          });
          hls.loadSource(selected.video.url);
          hls.attachMedia(video);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    } else {
      video.src = selected.video.url;
      video.load();
    }
    return () => {
      cancelled = true;
      video.removeEventListener("loadedmetadata", restore);
      hls?.destroy();
      audio?.pause();
    };
  }, [videoId, selected, retry]);

  if (!selected) return <UnavailableAlert />;

  return (
    <div className="flex h-screen flex-col bg-black">
      <div className="flex shrink-0 justify-end border-b border-white/10 bg-[#111114] px-4 py-3">
        <label className="flex items-center gap-2 text-sm text-stone-300">
          Qualidade
          <select
            className="w-32 rounded-lg border border-white/15 bg-[#1a1a20] px-3 py-2 text-sm text-white"
            value={selected.id}
            onChange={(event) => {
              const video = videoRef.current;
              if (video) resume.current = { time: video.currentTime, paused: video.paused };
              setSelectedId(event.target.value);
            }}
          >
            {qualities.map((quality) => (
              <option key={quality.id} value={quality.id}>
                {quality.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {failed && (
        <div role="alert" className="m-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-stone-100">
          <p className="font-semibold">Não foi possível reproduzir esta qualidade</p>
          <p className="mt-1 text-sm text-stone-300">Selecione outra qualidade ou tente novamente.</p>
          <button
            type="button"
            className="mt-3 text-sm font-semibold text-red-300 hover:text-red-200"
            onClick={() => setRetry((value) => value + 1)}
          >
            Tentar novamente
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 items-center">
        <video
          ref={videoRef}
          controls
          className="max-h-full w-full"
          aria-label="Reprodutor de vídeo"
          onTimeUpdate={syncAudio}
          onPlay={syncAudio}
          onPlaying={syncAudio}
          onPause={syncAudio}
          onSeeked={syncAudio}
          onVolumeChange={syncAudio}
          onRateChange={syncAudio}
          onWaiting={() => audioRef.current?.pause()}
          onError={() => setFailed(true)}
        >
          {subtitle && <track src={subtitle} srcLang="pt-BR" label="Português" kind="captions" default />}
        </video>
        <audio ref={audioRef} aria-hidden="true" className="hidden" onLoadedMetadata={syncAudio} onError={() => setFailed(true)} />
      </div>
    </div>
  );
}
