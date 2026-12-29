"use client";

import {
  AirPlayButton,
  CastButton,
  Container,
  Controls,
  FullscreenButton,
  MuteButton,
  PlayButton,
  Slider,
  type TextCueInit,
  Time,
  TimeSlider,
  useCreateTextTrack,
  VolumeSlider,
} from "@videojs/react";
import { GoogleCast } from "@videojs/react/extensions/google-cast";
import { HlsJsVideo } from "@videojs/react/media/hlsjs-video";
import { Video, VideoPlayer } from "@videojs/react/video";
import { Airplay, ArrowLeft, Cast, Check, Maximize, Minimize, Pause, Play, Settings2, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Storyboard, WatchVideo } from "@/src/lib/video/watch-info";
import { getPlaybackQualities } from "@/src/lib/video/playback-qualities";

type WatchPlayerProps = {
  videoId: string;
  title: string;
  formats: WatchVideo["formats"];
  subtitle?: string;
  storyboard?: Storyboard;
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

function SeekThumbnails({ storyboard }: { storyboard: Storyboard }) {
  const cues = useMemo(() => {
    const framesPerSheet = storyboard.rows * storyboard.columns;
    const result: TextCueInit[] = [];
    let start = 0;
    for (const sheet of storyboard.sheets) {
      const interval = sheet.duration / framesPerSheet;
      for (let frame = 0; frame < framesPerSheet; frame++) {
        result.push({
          startTime: start + frame * interval,
          endTime: start + (frame + 1) * interval,
          value: {
            url: sheet.url,
            width: storyboard.width,
            height: storyboard.height,
            coords: { x: (frame % storyboard.columns) * storyboard.width, y: Math.floor(frame / storyboard.columns) * storyboard.height },
          },
        });
      }
      start += sheet.duration;
    }
    return result;
  }, [storyboard]);
  useCreateTextTrack({ kind: "metadata", label: "thumbnails", cues });
  return null;
}

export function WatchPlayer({ videoId, title, formats, subtitle, storyboard }: WatchPlayerProps) {
  const router = useRouter();
  const qualities = useMemo(() => getPlaybackQualities(formats), [formats]);
  const [selectedId, setSelectedId] = useState<string>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [airPlayHint, setAirPlayHint] = useState(false);
  const selected = qualities.find((quality) => quality.id === selectedId) || qualities[0];
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const resume = useRef({ time: 0, paused: true });
  const audioSeekedAt = useRef(0);

  // A Chromecast cannot merge separate audio, so it gets a rendition that carries its own sound.
  // Safari on iOS has no Cast framework and loading it rejects with an unhandled error.
  const castOrigin = useSyncExternalStore(
    () => () => {},
    () => ("chrome" in window && !/iPhone|iPad|iPod/.test(navigator.userAgent) ? window.location.origin : ""),
    () => "",
  );
  const castQuality = qualities.find((quality) => !quality.audio && quality.video.protocol === "https");
  const castSource = castOrigin && castQuality ? new URL(castQuality.video.url, castOrigin).href : undefined;

  useEffect(() => {
    if (!airPlayHint) return;
    const timer = setTimeout(() => setAirPlayHint(false), 6000);
    return () => clearTimeout(timer);
  }, [airPlayHint]);

  const rememberPosition = () => {
    const video = videoRef.current;
    // A quality that failed to load reports 0; keep the position from before it.
    if (video?.readyState) resume.current = { time: video.currentTime, paused: video.paused };
  };

  const syncAudio = () => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video) return;
    resume.current = { time: video.currentTime, paused: video.paused };
    if (!audio || !selected?.audio) return;
    audio.muted = video.muted;
    audio.volume = video.volume;
    audio.playbackRate = video.playbackRate;
    // Seeking again before the previous seek lands restarts its download, and on a slow
    // connection the audio would never play; only a seek that got stuck is repeated.
    const seekPending = audio.seeking && performance.now() - audioSeekedAt.current < 3000;
    if (audio.readyState && !seekPending && Math.abs(audio.currentTime - video.currentTime) > 0.25) {
      audioSeekedAt.current = performance.now();
      audio.currentTime = video.currentTime;
    }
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
    if (video.readyState >= 1) restore();
    else video.addEventListener("loadedmetadata", restore, { once: true });
    if (audio) {
      audio.pause();
      if (selected.audio) audio.src = selected.audio.url;
      else audio.removeAttribute("src");
      audio.load();
    }
    return () => {
      cancelled = true;
      video.removeEventListener("loadedmetadata", restore);
      audio?.pause();
      // A replaced video keeps its connection open until it is garbage collected, and after a
      // few switches the browser's limit of 6 per host leaves the new audio waiting.
      setTimeout(() => {
        if (video.isConnected) return;
        video.removeAttribute("src");
        video.load();
      });
    };
  }, [videoId, selected, retry]);

  if (!selected) return <UnavailableAlert />;

  const mediaKey = `${selected.id}:${retry}`;
  const isHls = selected.video.protocol.startsWith("m3u8");
  const mediaProps = {
    ref: videoRef,
    src: selected.video.url,
    playsInline: true,
    // The subtitle track only loads from the streaming server's address with this.
    crossOrigin: "anonymous" as const,
    preload: "auto" as const,
    "aria-label": "Reprodutor de vídeo",
    onTimeUpdate: syncAudio,
    onPlay: syncAudio,
    onPlaying: syncAudio,
    onPause: syncAudio,
    onSeeked: syncAudio,
    onVolumeChange: syncAudio,
    onRateChange: syncAudio,
    onWaiting: () => audioRef.current?.pause(),
    onError: () => setFailed(true),
  };
  const children = subtitle ? <track src={subtitle} srcLang="pt-BR" label="Português" kind="captions" default /> : null;

  const goBack = () => {
    if (window.history.length > 1) router.back();
    else router.push("/");
  };

  const iconButton =
    "pointer-events-auto inline-flex size-10 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/20 focus-visible:bg-white/20 data-[hidden]:hidden data-[availability=unsupported]:hidden";
  const glass = "border border-white/20 bg-black/35 shadow-lg shadow-black/30 backdrop-blur-xl backdrop-saturate-150";
  const trackClass = "absolute inset-x-0 h-1 bg-white/30 group-data-[interactive]:h-1.5";

  return (
    <div className="fixed inset-0 bg-black">
      <VideoPlayer title={title}>
        <Container className="relative size-full overflow-hidden bg-black text-white">
          {isHls ? (
            <HlsJsVideo key={mediaKey} {...mediaProps} className="absolute inset-0 size-full object-contain">
              {children}
            </HlsJsVideo>
          ) : (
            <Video key={mediaKey} {...mediaProps} className="absolute inset-0 size-full object-contain">
              {children}
            </Video>
          )}
          {storyboard && <SeekThumbnails key={videoId} storyboard={storyboard} />}
          {castSource && <GoogleCast src={castSource} title={title} />}
          <PlayButton
            className="absolute inset-0 cursor-pointer"
            render={(props, state) => (
              <button {...props} type="button">
                {state.paused && (
                  <span className="absolute left-1/2 top-1/2 flex size-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-white/15 shadow-lg backdrop-blur-xl">
                    <Play size={30} fill="currentColor" aria-hidden />
                  </span>
                )}
              </button>
            )}
          />
          <Controls.Root>
            <Controls.Content className="pointer-events-none absolute inset-0 flex flex-col justify-between opacity-0 transition-opacity data-[visible]:opacity-100 [&:has(:focus-visible)]:opacity-100">
              <div className="flex items-center gap-2 p-3">
                <button type="button" onClick={goBack} aria-label="Voltar" className={`${iconButton} ${glass}`}>
                  <ArrowLeft size={22} aria-hidden />
                </button>
                <p className={`min-w-0 truncate rounded-full px-4 py-2 text-base font-semibold ${glass}`}>{title}</p>
              </div>
              <div className={`mx-3 mb-3 rounded-2xl px-3 pb-2 pt-3 ${glass}`}>
                <TimeSlider.Root className="group pointer-events-auto relative mx-2 flex h-5 cursor-pointer items-center">
                  <TimeSlider.Track className={trackClass}>
                    <TimeSlider.Buffer className="absolute left-0 top-0 h-full bg-white/30" style={{ width: "var(--media-slider-buffer)" }} />
                    <TimeSlider.Fill className="absolute left-0 top-0 h-full bg-white" style={{ width: "var(--media-slider-fill)" }} />
                  </TimeSlider.Track>
                  <Slider.Thumbnail.Root className="pointer-events-none absolute bottom-full mb-3 -translate-x-1/2 overflow-hidden opacity-0 group-data-[pointing]:opacity-100 data-[hidden]:hidden" style={{ left: "var(--media-slider-pointer)" }}>
                    <Slider.Thumbnail.Image className="block" />
                  </Slider.Thumbnail.Root>
                  <TimeSlider.Preview className="pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 bg-black/80 px-1.5 py-0.5 text-xs opacity-0 group-data-[pointing]:opacity-100" style={{ left: "var(--media-slider-pointer)" }}>
                    <TimeSlider.Value type="pointer" />
                  </TimeSlider.Preview>
                </TimeSlider.Root>
                <div className="flex items-center gap-1">
                  <PlayButton
                    className={iconButton}
                    render={(props, state) => (
                      <button {...props} type="button">
                        {state.paused ? <Play size={22} fill="currentColor" aria-hidden /> : <Pause size={22} fill="currentColor" aria-hidden />}
                      </button>
                    )}
                  />
                  <MuteButton
                    className={iconButton}
                    render={(props, state) => (
                      <button {...props} type="button">
                        {state.muted || state.volumeLevel === "off" ? <VolumeX size={22} aria-hidden /> : <Volume2 size={22} aria-hidden />}
                      </button>
                    )}
                  />
                  <VolumeSlider.Root className="group pointer-events-auto relative hidden h-5 w-20 cursor-pointer items-center sm:flex">
                    <VolumeSlider.Track className="absolute inset-x-0 h-1 bg-white/30">
                      <VolumeSlider.Fill className="absolute left-0 top-0 h-full bg-white" style={{ width: "var(--media-slider-fill)" }} />
                    </VolumeSlider.Track>
                  </VolumeSlider.Root>
                  <Time.Group className="pointer-events-none ml-2 flex items-center gap-1 text-sm tabular-nums">
                    <Time.Value type="current" />
                    <Time.Separator />
                    <Time.Value type="duration" />
                  </Time.Group>
                  <div className="flex-1" />
                  <div className="pointer-events-auto relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      aria-label={`Qualidade, ${selected.label}`}
                      onClick={() => setMenuOpen((open) => !open)}
                      className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold hover:bg-white/20"
                    >
                      <Settings2 size={20} aria-hidden />
                      {selected.label}
                    </button>
                    {menuOpen && (
                      <div role="menu" aria-label="Qualidade" className={`absolute bottom-full right-0 mb-2 max-h-[60vh] min-w-40 overflow-auto rounded-2xl py-1 ${glass} bg-black/60`}>
                        {qualities.map((quality) => (
                          <button
                            key={quality.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={quality.id === selected.id}
                            onClick={() => {
                              rememberPosition();
                              setSelectedId(quality.id);
                              setMenuOpen(false);
                            }}
                            className="flex h-10 w-full items-center justify-between gap-4 px-4 text-left text-sm hover:bg-white/20"
                          >
                            {quality.label}
                            {quality.id === selected.id && <Check size={16} aria-hidden />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <AirPlayButton
                    className={iconButton}
                    render={(props, state) => (
                      <button
                        {...props}
                        type="button"
                        aria-label="AirPlay"
                        onClick={(event) => {
                          // The TV receives only the picture of a video-only quality, so switch to one that carries its own sound first.
                          const withSound = qualities.find((quality) => !quality.audio);
                          if (selected.audio && withSound) {
                            event.preventDefault();
                            rememberPosition();
                            setSelectedId(withSound.id);
                            setAirPlayHint(true);
                            return;
                          }
                          setAirPlayHint(false);
                          props.onClick?.(event);
                        }}
                      >
                        <Airplay size={22} fill={state.state === "connected" ? "currentColor" : "none"} aria-hidden />
                      </button>
                    )}
                  />
                  <CastButton
                    className={iconButton}
                    render={(props, state) => (
                      <button {...props} type="button" aria-label={state.connection === "connected" ? "Parar transmissão" : "Transmitir"}>
                        <Cast size={22} fill={state.connection === "connected" ? "currentColor" : "none"} aria-hidden />
                      </button>
                    )}
                  />
                  <FullscreenButton
                    className={iconButton}
                    render={(props, state) => (
                      <button {...props} type="button">
                        {state.fullscreen ? <Minimize size={22} aria-hidden /> : <Maximize size={22} aria-hidden />}
                      </button>
                    )}
                  />
                </div>
              </div>
            </Controls.Content>
          </Controls.Root>
          {airPlayHint && (
            <p role="status" className={`pointer-events-none absolute inset-x-4 top-20 z-40 mx-auto w-fit max-w-md rounded-2xl px-4 py-2 text-sm ${glass}`}>
              Qualidade ajustada para {selected.label} para transmitir com som. Toque no AirPlay de novo.
            </p>
          )}
          {failed && (
            <div role="alert" className="absolute inset-x-4 top-16 z-40 mx-auto max-w-md border border-red-500/30 bg-red-950/90 p-4 text-stone-100">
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
        </Container>
      </VideoPlayer>
      <audio ref={audioRef} aria-hidden="true" className="hidden" onLoadedMetadata={syncAudio} onError={() => setFailed(true)} />
    </div>
  );
}
