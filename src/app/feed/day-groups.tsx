import type { EditorialCollectionGroupItem } from "@/db/queries/editorial-collections";
import type { FeedItem } from "@/lib/feed/model";
import { FeedEventCard } from "./event-card";
import { groupFeedItemsByDay } from "./presentation";

export function FeedDayGroups({ items, currentAuthorId, tiles = [], ratingAuthor = null }: {
  items: FeedItem[];
  currentAuthorId?: number;
  tiles?: EditorialCollectionGroupItem[];
  ratingAuthor?: { name: string; code: string } | null;
}) {
  const tileById = new Map(tiles.map(tile => [tile.mediaItemId, tile]));
  function tileFor(item: FeedItem) {
    return item.mediaItemId ? tileById.get(item.mediaItemId) : undefined;
  }

  return <div className="space-y-5">
    {groupFeedItemsByDay(items).map(group => <section key={group.day} aria-labelledby={`feed-day-${group.day}`}>
      <h2 id={`feed-day-${group.day}`} className="mb-5 flex items-center gap-3 text-xl text-stone-800">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-stone-500" />
        <time dateTime={group.day}>{group.label}</time>
        <span aria-hidden="true" className="h-px flex-1 bg-stone-400/25" />
      </h2>
      <ol className="grid grid-cols-2 gap-x-3 gap-y-1.5 [--feed-card-width:100%] sm:grid-cols-[repeat(auto-fill,minmax(0,var(--feed-card-width)))] sm:gap-x-4 sm:[--feed-card-width:14rem]">
        {group.items.map(item => <li key={item.key} className={item.groupedMedia || item.kind === "series" || item.kind === "collection" || item.kind === "tier-list" || item.kind === "achievement" || (item.mediaItemId && tileById.has(item.mediaItemId)) ? "row-span-2 mb-4 grid min-w-0 grid-rows-subgrid [&>div]:row-span-2 [&>div]:grid [&>div]:grid-rows-subgrid [&>div>:last-child]:self-end" : "col-span-2 row-span-2 mb-4 min-w-0 self-end sm:max-w-[29rem]"}>
          <FeedEventCard item={item} tile={tileFor(item)} tilesById={tileById}
            currentAuthorId={currentAuthorId} ratingAuthor={ratingAuthor} />
        </li>)}
      </ol>
    </section>)}
  </div>;
}
