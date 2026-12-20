"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { MediaItemQuote } from "@/lib/media/quotes";

export function MediaItemQuotes({ quotes, initialIndex }: { quotes: MediaItemQuote[]; initialIndex: number }) {
  const [index, setIndex] = useState(initialIndex);
  const count = quotes.length;
  const quote = quotes[index % count];
  if (!quote) return null;
  function move(step: number) {
    setIndex(current => (current + step + count) % count);
  }

  return (
    <figure className={`relative mt-5 border border-amber-900/15 bg-amber-50 px-5 pt-4 text-stone-800 shadow-sm ${count > 1 ? "pb-1" : "pb-4"}`}>
      <span aria-hidden="true" className="absolute left-3 top-1 font-serif text-5xl text-red-900/35">“</span>
      <span aria-hidden="true" className="absolute right-3 top-1 font-serif text-5xl text-red-900/35">”</span>
      <div aria-live="polite" aria-atomic="true" className="pl-5 [overflow-wrap:anywhere]">
        <blockquote className="whitespace-pre-wrap pr-5 font-serif text-lg italic leading-snug">{quote.text}</blockquote>
        {quote.attribution && <p className="mt-2 text-right text-sm text-stone-600">— {quote.attribution}</p>}
      </div>
      {count > 1 && (
        <div className="mt-2 flex items-center justify-center gap-2 text-xs tabular-nums text-stone-600">
          <Button type="button" variant="ghost" size="icon" aria-label="Предыдущая цитата" onClick={() => move(-1)}><ChevronLeft /></Button>
          <span>{index % count + 1} / {count}</span>
          <Button type="button" variant="ghost" size="icon" aria-label="Следующая цитата" onClick={() => move(1)}><ChevronRight /></Button>
        </div>
      )}
    </figure>
  );
}
