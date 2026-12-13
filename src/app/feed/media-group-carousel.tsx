"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";

import { loadFeedGroup } from "./group-actions";

import { CarouselArrowButton } from "@/components/archive/carousel-arrow-button";

export function FeedMediaGroupCarousel({ slides: initialSlides, total, anchor, initialBefore, swipeEnabled = true }: { slides: readonly ReactNode[]; total: number; anchor: string; initialBefore: string; swipeEnabled?: boolean }) {
  const [slides, setSlides] = useState(initialSlides);
  const [before, setBefore] = useState(initialBefore);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const loading = useRef(false);
  const [index, setIndex] = useState(0);
  const pointerStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const didSwipe = useRef(false);
  const current = Math.min(index, slides.length - 1);

  function move(offset: number) {
    if (loading.current) return;
    if (offset <= 0 || index + offset < slides.length) {
      setIndex(index => Math.max(0, Math.min(index + offset, slides.length - 1)));
      return;
    }
    if (loading.current || exhausted || slides.length >= total) return;
    loading.current = true;
    setError(false);
    startTransition(async () => {
      try {
        const page = await loadFeedGroup(anchor, before, !swipeEnabled);
        if (page.before) {
          setBefore(page.before);
        }
        if (page.slides.length) {
          setSlides(slides => [...slides, ...page.slides]);
          setIndex(index => index + 1);
        } else setExhausted(true);
      } catch {
        setError(true);
      } finally {
        loading.current = false;
      }
    });
  }

  return (
    <div
      className={`relative min-w-0 ${swipeEnabled ? "touch-pan-y" : "touch-auto"}`}
      onPointerDown={event => {
        didSwipe.current = false;
        if (swipeEnabled && event.pointerType === "touch") {
          pointerStart.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        }
      }}
      onPointerCancel={() => { pointerStart.current = null; }}
      onPointerUp={event => {
        const start = pointerStart.current;
        pointerStart.current = null;
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) < 36 || Math.abs(dx) <= Math.abs(dy)) return;
        didSwipe.current = true;
        move(dx < 0 ? 1 : -1);
      }}
      onClickCapture={event => {
        if (!didSwipe.current || event.detail === 0) return;
        didSwipe.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {slides[current]}
      <span className="sr-only" aria-live="polite">Запись {current + 1} из {total}</span>
      {error ? <p role="status" className="text-xs text-stone-600">Не удалось загрузить записи. Нажмите стрелку ещё раз.</p> : null}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 aspect-[2/3]">
        <CarouselArrowButton direction="previous" aria-label="Более новая запись" disabled={pending || current <= 0}
          className="pointer-events-auto absolute top-1/2 left-1.5 size-10 -translate-y-1/2 border-white/85 bg-stone-950/85 text-white/85 hover:border-white hover:bg-stone-950 hover:text-white disabled:pointer-events-auto disabled:opacity-40 [&_svg]:size-5"
          onClick={() => move(-1)} />
        <CarouselArrowButton direction="next" aria-label="Более ранняя запись" disabled={pending || (current >= slides.length - 1 && (exhausted || slides.length >= total))}
          className="pointer-events-auto absolute top-1/2 right-1.5 size-10 -translate-y-1/2 border-white/85 bg-stone-950/85 text-white/85 hover:border-white hover:bg-stone-950 hover:text-white disabled:pointer-events-auto disabled:opacity-40 [&_svg]:size-5"
          onClick={() => move(1)} />
      </div>
    </div>
  );
}
