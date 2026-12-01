"use client";

import { X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";

type ImageViewerProps = {
  alt: string;
  children: React.ReactNode | ((open: () => void) => React.ReactNode);
  overlayZIndex?: number;
  src?: string;
  sideContent?: React.ReactNode;
  title?: string;
  triggerClassName?: string;
};

export function ImageViewer({
  alt,
  children,
  overlayZIndex,
  src,
  sideContent,
  title,
  triggerClassName,
}: ImageViewerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  return (
    <>
      {typeof children === "function" ? children(() => setIsOpen(true)) : <button
        type="button"
        className={`border-0 bg-transparent p-0 ${triggerClassName ?? ""}`}
        onClick={() => setIsOpen(true)}
      >
        {children}
      </button>}

      {isOpen
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={title ? titleId : undefined}
              className="fixed inset-0 z-[100] grid place-items-center bg-stone-950/88 p-4 backdrop-blur-sm"
              style={overlayZIndex === undefined ? undefined : { zIndex: overlayZIndex }}
              onClick={() => setIsOpen(false)}
            >
              {title ? (
                <h2 id={titleId} className="sr-only">
                  {title}
                </h2>
              ) : null}
              <button
                type="button"
                aria-label="Закрыть"
                className="absolute right-4 top-4 grid size-10 place-items-center rounded-full border border-stone-200/30 bg-stone-950/70 text-stone-50 shadow-lg transition-colors hover:border-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50"
                onClick={(event) => {
                  event.stopPropagation();
                  setIsOpen(false);
                }}
              >
                <X className="size-5" aria-hidden="true" />
              </button>
              <div
                className={sideContent ? "grid max-h-[90dvh] w-full max-w-6xl gap-6 overflow-y-auto md:grid-cols-2 md:items-start md:overflow-hidden" : undefined}
                onClick={(event) => event.stopPropagation()}
              >
                {src ? (
                  <div className="min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={src}
                      alt={alt}
                      className={sideContent ? "mx-auto max-h-[45vh] max-w-full object-contain shadow-2xl shadow-stone-950 md:max-h-[85vh]" : "max-h-[92vh] max-w-[94vw] object-contain shadow-2xl shadow-stone-950"}
                    />
                  </div>
                ) : <div className="grid aspect-square place-items-center rounded bg-stone-800 text-sm text-stone-400">Нет обложки</div>}
                {sideContent ? <div className="min-w-0 text-stone-100 md:max-h-[85dvh] md:overflow-y-auto md:pr-3">{sideContent}</div> : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
