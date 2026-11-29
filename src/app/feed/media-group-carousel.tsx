"use client";

import { useRef, useState, type ReactNode } from "react";

import { CarouselArrowButton } from "@/components/archive/carousel-arrow-button";

export function FeedMediaGroupCarousel({ slides, swipeEnabled = true }: { slides: readonly ReactNode[]; swipeEnabled?: boolean }) {
  const [index, setIndex] = useState(0);
  const pointerStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const didSwipe = useRef(false);
  const current = Math.min(index, slides.length - 1);

  function move(offset: number) {
    setIndex(index => Math.max(0, Math.min(index + offset, slides.length - 1)));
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
      <span className="sr-only" aria-live="polite">Запись {current + 1} из {slides.length}</span>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 aspect-[2/3]">
        {current > 0 ? (
          <CarouselArrowButton direction="previous" aria-label="Более новая запись"
            className="pointer-events-auto absolute top-1/2 left-1.5 size-10 -translate-y-1/2 border-white/85 bg-stone-950/85 text-white/85 hover:border-white hover:bg-stone-950 hover:text-white [&_svg]:size-5"
            onClick={() => move(-1)} />
        ) : null}
        {current < slides.length - 1 ? (
          <CarouselArrowButton direction="next" aria-label="Более ранняя запись"
            className="pointer-events-auto absolute top-1/2 right-1.5 size-10 -translate-y-1/2 border-white/85 bg-stone-950/85 text-white/85 hover:border-white hover:bg-stone-950 hover:text-white [&_svg]:size-5"
            onClick={() => move(1)} />
        ) : null}
      </div>
    </div>
  );
}
