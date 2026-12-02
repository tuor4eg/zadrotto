"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CarouselArrowButton } from "@/components/archive/carousel-arrow-button";

type ImageViewerContent = {
  alt: string;
  overlayZIndex?: number;
  src?: string;
  sideContent?: React.ReactNode;
  title?: string;
};

type ImageViewerProps = ImageViewerContent & {
  children: React.ReactNode | ((open: () => void) => React.ReactNode);
  triggerClassName?: string;
};

export function ImageViewer({ children, triggerClassName, ...content }: ImageViewerProps) {
  const [isOpen, setIsOpen] = useState(false);

  return <>
    {typeof children === "function" ? children(() => setIsOpen(true)) : <button
      type="button"
      className={`border-0 bg-transparent p-0 ${triggerClassName ?? ""}`}
      onClick={() => setIsOpen(true)}
    >
      {children}
    </button>}
    {isOpen ? <ImageViewerDialog {...content} onClose={() => setIsOpen(false)} /> : null}
  </>;
}

export function ImageViewerDialog({ alt, overlayZIndex, src, sideContent, title, onClose, navigation, contentKey }: ImageViewerContent & {
  onClose: () => void;
  navigation?: {
    previous?: { label: string; select: () => void };
    next?: { label: string; select: () => void };
  };
  contentKey?: React.Key;
}) {
  const titleId = useId();
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      const action = event.key === "ArrowLeft" ? navigation?.previous : event.key === "ArrowRight" ? navigation?.next : undefined;
      if (!action || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      action.select();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [navigation, onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      className={`fixed inset-0 z-[100] grid place-items-center bg-stone-950/88 py-4 backdrop-blur-sm ${navigation ? "px-[3.25rem] sm:px-16" : "px-4"}`}
      style={overlayZIndex === undefined ? undefined : { zIndex: overlayZIndex }}
      onClick={onClose}
    >
      {title ? <h2 id={titleId} className="sr-only" aria-live={navigation ? "polite" : undefined}>{title}</h2> : null}
      <button
        ref={closeButton}
        type="button"
        aria-label="Закрыть"
        className="absolute right-4 top-4 z-10 grid size-10 place-items-center rounded-full border border-stone-200/30 bg-stone-950/70 text-stone-50 shadow-lg transition-colors hover:border-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50"
        onClick={event => {
          event.stopPropagation();
          onClose();
        }}
      >
        <X className="size-5" aria-hidden="true" />
      </button>
      <div className={sideContent ? "relative w-full max-w-6xl" : "relative max-w-full"}>
        {navigation ? (["previous", "next"] as const).map(direction => {
          const action = navigation[direction];
          return <CarouselArrowButton
            key={direction}
            direction={direction}
            size="default"
            aria-label={action?.label ?? (direction === "previous" ? "Предыдущая часть" : "Следующая часть")}
            aria-disabled={!action}
            className={`absolute top-1/2 z-10 size-11 -translate-y-1/2 border-stone-200/40 bg-stone-950/80 transition-colors focus-visible:outline-stone-50 aria-disabled:cursor-default aria-disabled:opacity-30 aria-[disabled=false]:hover:border-stone-100 aria-[disabled=false]:hover:bg-stone-700 aria-[disabled=false]:hover:text-white sm:size-[3.25rem] [&>svg]:size-6 ${direction === "previous" ? "right-full mr-1.5 sm:mr-2" : "left-full ml-1.5 sm:ml-2"}`}
            onClick={event => {
              event.stopPropagation();
              action?.select();
            }}
          />;
        }) : null}
        <div
          key={contentKey}
          className={sideContent ? "grid max-h-[90dvh] w-full max-w-6xl gap-6 overflow-y-auto md:grid-cols-2 md:items-start md:overflow-hidden" : undefined}
          onClick={event => event.stopPropagation()}
        >
          {src ? (
            <div className="min-w-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt={alt}
                className={sideContent ? "mx-auto max-h-[45vh] max-w-full object-contain shadow-2xl shadow-stone-950 md:max-h-[85vh]" : navigation ? "max-h-[92vh] max-w-[calc(100vw-6.5rem)] object-contain shadow-2xl shadow-stone-950 sm:max-w-[calc(100vw-8rem)]" : "max-h-[92vh] max-w-[94vw] object-contain shadow-2xl shadow-stone-950"}
              />
            </div>
          ) : <div className="grid aspect-square place-items-center rounded bg-stone-800 text-sm text-stone-400">Нет обложки</div>}
          {sideContent ? <div className="min-w-0 text-stone-100 md:max-h-[85dvh] md:overflow-y-auto md:pr-3">{sideContent}</div> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
