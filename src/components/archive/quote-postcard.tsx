"use client";

import { BookOpen, Snowflake, X } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ImageWithFallback } from "@/components/ui/image-with-fallback";
import type { PostcardQuote } from "@/lib/media/quotes";
import styles from "./quote-postcard.module.css";

type Props = { x: number; y: number; onClose: () => void };

function position(anchor: number, size: number, viewport: number) {
  const preferred = anchor + size + 24 <= viewport ? anchor + 14 : anchor - size - 14;
  return Math.max(10, Math.min(preferred, viewport - size - 10));
}

export function PaperPostcard({ x, y, title, children, onClose }: Props & { title: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const card = ref.current!;
    const place = () => {
      const viewport = document.documentElement;
      card.style.left = `${position(x, card.offsetWidth, viewport.clientWidth)}px`;
      card.style.top = `${position(y, card.offsetHeight, viewport.clientHeight)}px`;
    };
    const outside = (event: Event) => { if (!event.composedPath().includes(card)) onClose(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    window.addEventListener("resize", place);
    document.addEventListener("keydown", escape);
    document.addEventListener("click", outside, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("click", outside, true);
    };
  }, [x, y, onClose]);

  return (
    <aside ref={ref} aria-label={title} className={styles.card}>
      <div className="flex items-center gap-2 border-b border-dashed border-amber-900/35 pb-2">
        <Snowflake aria-hidden className="size-5 shrink-0 text-teal-800" />
        <h2 className="text-xs font-bold uppercase tracking-widest text-red-900">{title}</h2>
        <Button type="button" size="icon" variant="ghost" aria-label="Закрыть открытку" className="ml-auto shrink-0" onClick={onClose}><X /></Button>
      </div>
      {children}
    </aside>
  );
}

export function QuotePostcard({ quote, ...props }: Props & { quote: PostcardQuote }) {
  return (
    <PaperPostcard {...props} title="Послание из архива">
      <div className="relative my-4 px-6" aria-live="polite">
        <span aria-hidden className="absolute -top-2 left-0 font-serif text-4xl text-red-900/55">“</span>
        <blockquote className="whitespace-pre-wrap font-serif text-lg italic leading-snug">{quote.text}</blockquote>
        <span aria-hidden className="absolute -top-2 right-0 font-serif text-4xl text-red-900/55">”</span>
        {quote.attribution && <p className="mt-2 text-right text-sm">— {quote.attribution}</p>}
      </div>
      <Link href={`/media/${encodeURIComponent(quote.code)}`} onClick={props.onClose}
        className="group flex items-center gap-3 border-t border-dashed border-amber-900/35 pt-3 text-sm focus-visible:outline-2">
        <span className="grid h-14 w-10 shrink-0 place-items-center overflow-hidden bg-amber-900/10 shadow-sm ring-2 ring-white/70">
          <ImageWithFallback alt="" src={quote.cover ?? undefined} className="size-full object-cover" fallback={<BookOpen aria-hidden />} />
        </span>
        <span className="min-w-0 font-semibold group-hover:underline">{quote.title}{quote.releaseYear && ` (${quote.releaseYear})`}</span>
        <Snowflake aria-hidden className="ml-auto size-6 shrink-0 rotate-12 text-teal-800/50" />
      </Link>
    </PaperPostcard>
  );
}
