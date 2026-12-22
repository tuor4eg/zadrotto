import Link from "next/link";
import { Clock3 } from "lucide-react";
import { FeedEventCard } from "@/app/feed/event-card";
import type { FeedItem } from "@/lib/feed/model";
import type { EditorialCollectionGroupItem } from "@/db/queries/editorial-collections";

import { HOME_CARD_SIZE, homeCardVisibility } from "./home-card-layout";

export function ArchiveFeed({ items, tiles, currentAuthor }: {
  items: FeedItem[];
  tiles: EditorialCollectionGroupItem[];
  currentAuthor: { id: number; name: string; code: string } | null;
}) {
  const tileById = new Map(tiles.map(tile => [tile.mediaItemId, tile]));
  return <section className="archive-paper archive-panel overflow-hidden p-4 sm:p-5" data-seasonal-surface="feed" aria-labelledby="main-archive-feed-title">
    <div className="mb-5 flex items-center justify-between gap-3">
      <h2 id="main-archive-feed-title" className="media-carrier-font-pc-steam flex items-center gap-2 text-2xl leading-none text-stone-950">
        <Clock3 aria-hidden="true" className="size-5 shrink-0 text-red-950/70" />
        Лента
      </h2>
      <Link href="/feed" className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-stone-600 hover:text-red-950">Смотреть всё →</Link>
    </div>
    <div className="@container media-carrier-font-pc-steam [&_*]:[font-family:inherit]">
      {items.length > 0 ? <ol className={`archive-scrollbar grid auto-cols-max grid-flow-col grid-rows-[auto_auto] snap-x snap-proximity items-end gap-x-4 gap-y-1.5 overflow-x-auto pb-2 md:overflow-visible ${HOME_CARD_SIZE}`}>
        {items.slice(0, homeCardVisibility.length).map((item, index) => <li key={item.key} className={`row-span-2 w-(--feed-card-width) min-w-0 snap-start ${homeCardVisibility[index]} ${item.groupedMedia || item.kind === "series" || item.kind === "collection" || item.kind === "tier-list" || item.kind === "achievement" || (item.mediaItemId && tileById.has(item.mediaItemId)) ? "grid grid-rows-subgrid self-stretch [&>div]:row-span-2 [&>div]:grid [&>div]:grid-rows-subgrid [&>div>:last-child]:self-end" : ""}`}>
          <FeedEventCard item={item} tile={item.mediaItemId ? tileById.get(item.mediaItemId) : undefined} tilesById={tileById} currentAuthorId={currentAuthor?.id} ratingAuthor={currentAuthor} horizontalScroll />
        </li>)}
      </ol>
        : <p className="py-12 text-center text-xs text-stone-500">В архиве пока ничего нового.</p>}
    </div>
  </section>;
}
