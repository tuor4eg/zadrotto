import { EditorialEntryGroupTile } from "@/components/archive/editorial-entry-group-tile";
import type { EditorialCollectionGroupItem } from "@/db/queries/editorial-collections";
import Image from "next/image";
import { ImageWithFallback } from "@/components/ui/image-with-fallback";
import Link from "next/link";
import { BookOpen, Trophy } from "lucide-react";
import { encodeFeedCursor, type FeedItem } from "@/lib/feed/model";
import type { ReactElement } from "react";
import { FeedMediaGroupCarousel } from "./media-group-carousel";
import { FeedEventDescription } from "./event-description";

export function FeedEventCard({ item, tile, currentAuthorId, ratingAuthor = null, horizontalScroll = false, hideAction = false, tilesById }: {
  item: FeedItem;
  tile?: EditorialCollectionGroupItem;
  currentAuthorId?: number;
  ratingAuthor?: { name: string; code: string } | null;
  horizontalScroll?: boolean;
  hideAction?: boolean;
  tilesById?: ReadonlyMap<number, EditorialCollectionGroupItem>;
}): ReactElement {
  if (item.groupedMedia) {
    return (
      <div className="flex w-[var(--feed-card-width,8rem)] max-w-full min-w-0 flex-col gap-1.5 sm:w-[var(--feed-card-width,9rem)]">
        <p className="wrap-anywhere pl-[11px] text-sm leading-5 text-stone-700">
          <FeedEventDescription item={item} currentAuthorId={currentAuthorId} />
        </p>
        <FeedMediaGroupCarousel total={item.groupTotal ?? item.groupedMedia.length} anchor={encodeFeedCursor(item.cursor)} initialBefore={encodeFeedCursor(item.groupedMedia.at(-1)!.cursor)} swipeEnabled={!horizontalScroll} key={item.groupedMedia.map(member => member.key).join(",")}
          slides={item.groupedMedia.map(member => (
            <FeedEventCard key={member.key} item={member}
              tile={member.mediaItemId ? tilesById?.get(member.mediaItemId) : undefined}
              currentAuthorId={currentAuthorId} ratingAuthor={ratingAuthor} horizontalScroll={horizontalScroll} hideAction />
          ))} />
      </div>
    );
  }

  if (item.kind === "achievement") {
    return (
      <div className="flex w-[var(--feed-card-width,8rem)] max-w-full min-w-0 flex-col gap-1.5 sm:w-[var(--feed-card-width,9rem)]">
        <p className="wrap-anywhere pl-[11px] text-sm leading-5 text-stone-700">
          <FeedEventDescription item={item} currentAuthorId={currentAuthorId} />
        </p>
        <div className="flex w-full min-w-0 flex-col gap-1.5 self-start!">
          <Link href={item.href} className="group flex min-w-0 flex-col gap-1.5 text-center text-stone-950">
            <span className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-full bg-stone-800/10">
              {item.imageUrl
                ? <Image src={item.imageUrl} alt="" fill sizes="(min-width: 640px) 144px, 128px" className="object-contain p-1" unoptimized />
                : <Trophy className="size-7 text-stone-500" aria-hidden="true" />}
            </span>
            <span className="wrap-anywhere text-base leading-tight underline-offset-4 group-hover:underline">{item.title}</span>
          </Link>
          {item.partLabel ? <p className="text-center text-xs leading-5 text-stone-500">{item.partLabel}</p> : null}
        </div>
      </div>
    );
  }

  const metadata = [item.mediaTypeName ?? tile?.item.mediaTypeName, item.releaseYear ?? tile?.item.releaseYear].filter(value => value !== null && value !== undefined && value !== "").join(" · ");
  const isTierList = item.kind === "tier-list";
  if (tile || item.kind === "series" || item.kind === "collection" || isTierList || hideAction) {
    return (
      <div className="flex w-[var(--feed-card-width,8rem)] max-w-full min-w-0 flex-col gap-1.5 sm:w-[var(--feed-card-width,9rem)]">
        {!hideAction && <p className="wrap-anywhere pl-[11px] text-sm leading-5 text-stone-700">
          <FeedEventDescription item={item} currentAuthorId={currentAuthorId} />
        </p>}
        <div className="flex min-w-0 flex-col gap-1.5">
          {tile ? <EditorialEntryGroupTile
            {...tile}
            href={item.href}
            currentAuthor={currentAuthorId !== undefined}
            ratingAuthor={ratingAuthor}
            horizontalScroll={horizontalScroll}
            showMetadata={false}
          /> : (
            <Link href={item.href} className="relative block aspect-[2/3] overflow-hidden rounded-md bg-stone-800/10" aria-label={item.title}>
              {isTierList ? <ImageWithFallback src={item.imageUrl ?? undefined} alt="" loading="lazy" width={128} height={192} className="h-full w-full object-contain" fallback={<span className="grid h-full place-items-center text-stone-500"><BookOpen className="size-7" aria-hidden="true" /></span>} /> : item.imageUrl
                ? <Image src={item.imageUrl} alt="" fill sizes="(min-width: 640px) 144px, 128px" className="object-cover" unoptimized />
                : <span className="grid h-full place-items-center text-stone-500"><BookOpen className="size-7" aria-hidden="true" /></span>}
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-stone-950/90 via-stone-950/70 to-transparent pr-2.5 pl-[11px] pt-8 pb-3 text-base leading-tight text-stone-50">
                <span className="line-clamp-2 wrap-anywhere">{item.title}</span>
              </span>
            </Link>
          )}
          <p className="min-h-5 truncate pl-[11px] text-xs leading-5 text-stone-500" title={metadata || undefined} aria-hidden={!metadata}>{metadata}</p>
        </div>
      </div>
    );
  }

  return <div className="flex min-w-0 items-stretch gap-3">
          <Link href={item.href} className="relative block aspect-[2/3] w-[calc(var(--feed-card-width,8rem)/2)] shrink-0 overflow-hidden rounded-md bg-stone-800/10" aria-label={item.title}>
            {item.imageUrl ? <Image src={item.imageUrl} alt="" fill sizes="64px" className="object-cover" unoptimized />
              : <span className="grid h-full place-items-center text-stone-500"><BookOpen className="size-7" aria-hidden="true" /></span>}
          </Link>
          <div className="flex min-w-0 flex-1 flex-col">
            <p className="break-words text-sm leading-5 text-stone-700"><FeedEventDescription item={item} currentAuthorId={currentAuthorId} /></p>
            <Link href={item.href} className="mt-1 inline-block break-words text-lg leading-6 text-stone-950 underline-offset-4 hover:underline">{item.title}</Link>
            {item.partLabel ? <p className="mt-1 text-xs text-stone-600">{item.partLabel}</p> : null}
            {metadata ? <p className="mt-auto pt-2 text-xs leading-5 text-stone-500">{metadata}</p> : null}
          </div>
  </div>;
}
