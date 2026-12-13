import Link from "next/link";
import { Heart } from "lucide-react";
import { ResponsiveTileGrid, type ResponsiveTileDescriptor } from "@/components/archive/responsive-tile-grid";

export function RecentWantedShowcase({ items, allHref }: { items: ResponsiveTileDescriptor[]; allHref: string }) {
  return <section className="archive-paper archive-panel min-w-0 p-4 sm:p-5" aria-labelledby="recent-wanted-title">
    <div className="mb-4 flex items-center justify-between gap-3 border-b border-stone-400/25 pb-3">
      <h2 id="recent-wanted-title" className="flex min-w-0 items-center gap-2 font-serif text-xl leading-none sm:text-2xl">
        <Heart className="size-5 shrink-0 text-red-950/70" aria-hidden="true" />Желаемое
      </h2>
      <Link href={allHref} className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-stone-600 hover:text-red-950">Смотреть всё →</Link>
    </div>
    {items.length ? <ResponsiveTileGrid items={items} initialColumnCount={4} variant="topCompact" /> : <p className="py-8 text-center font-mono text-sm text-stone-500">Пока нет записей в желаемом</p>}
  </section>;
}
