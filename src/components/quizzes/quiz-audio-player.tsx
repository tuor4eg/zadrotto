"use client";

import { LoaderCircle, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type WaveSurfer from "wavesurfer.js";

import { Button } from "@/components/ui/button";

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function QuizAudioPlayer({ src }: { src: string }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <AudioClip key={`${src}:${attempt}`} src={src} retry={() => setAttempt((n) => n + 1)} />
  );
}

function AudioClip({ src, retry }: { src: string; retry: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<WaveSurfer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState(1);

  useEffect(() => {
    if (!container.current) return;
    let disposed = false;
    void import("wavesurfer.js").then(({ default: WaveSurfer }) => {
      if (disposed || !container.current) return;
      const wave = WaveSurfer.create({
        container: container.current,
        url: src,
        height: 48,
        barWidth: 3,
        barGap: 2,
        barRadius: 2,
        waveColor: "#a8a29e",
        progressColor: "#1c1917",
        cursorColor: "#1c1917",
        dragToSeek: true,
      });
      player.current = wave;
      wave.on("ready", setDuration);
      wave.on("timeupdate", setTime);
      wave.on("play", () => setPlaying(true));
      wave.on("pause", () => setPlaying(false));
      wave.on("finish", () => setPlaying(false));
      wave.on("error", () => setFailed(true));
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => {
      disposed = true;
      player.current?.destroy();
      player.current = null;
    };
  }, [src]);

  async function togglePlayback() {
    const wave = player.current;
    if (!wave) return;
    if (wave.getCurrentTime() >= duration) wave.setTime(0);
    try {
      await wave.playPause();
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setFailed(true);
    }
  }

  if (failed) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-center gap-2 text-sm text-stone-700">
        Не удалось воспроизвести аудио.
        <Button type="button" size="sm" variant="outline" onClick={retry}>Повторить</Button>
      </div>
    );
  }

  const ended = duration > 0 && time >= duration;
  return (
    <div data-quiz-scroll className="archive-control-surface w-full min-w-0 max-w-xl rounded-lg border border-stone-400/40 p-3">
      <div className="flex items-center gap-3">
        <Button
          type="button"
          size="icon"
          className="size-11 shrink-0 rounded-full"
          disabled={!duration}
          aria-label={playing ? "Пауза" : ended ? "Слушать снова" : "Воспроизвести"}
          onClick={togglePlayback}
        >
          {!duration ? <LoaderCircle className="animate-spin" /> : playing ? (
            <Pause fill="currentColor" />
          ) : ended ? <RotateCcw /> : <Play fill="currentColor" />}
        </Button>
        <div className="relative min-w-0 flex-1">
          <div ref={container} className="h-12 cursor-pointer" />
          <input
            type="range"
            aria-label="Позиция воспроизведения"
            aria-valuetext={formatTime(time)}
            className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:inset-x-0 focus-visible:bottom-0 focus-visible:w-full"
            disabled={!duration}
            min={0}
            max={duration}
            step={0.1}
            value={time}
            onChange={(event) => player.current?.setTime(event.target.valueAsNumber)}
          />
        </div>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs tabular-nums text-stone-600">
        <span>{duration ? `${formatTime(time)} / ${formatTime(duration)}` : "Загрузка…"}</span>
        <label className="flex items-center gap-2">
          {volume ? <Volume2 size={16} /> : <VolumeX size={16} />}
          <input
            type="range"
            aria-label="Громкость"
            className="h-8 w-20 cursor-pointer accent-stone-900"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(event) => {
              const value = event.target.valueAsNumber;
              player.current?.setVolume(value);
              setVolume(value);
            }}
          />
        </label>
      </div>
    </div>
  );
}
