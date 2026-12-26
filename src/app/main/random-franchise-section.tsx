import Link from "next/link"
import type { ReactNode } from "react"
import { Layers3, Tag } from "lucide-react"

import { RateableMediaItemTile, TileRatingScope } from "@/components/archive/tile-rating-scope"
import type { getRandomPublishedGroupPreview } from "@/db/queries/franchises"
import { getMediaTypeLabel, type MediaTypeOption } from "@/lib/media/types"
import { HOME_CARD_SIZE, homeCardVisibility } from "./home-card-layout"

type RandomFranchisePreview = Awaited<ReturnType<typeof getRandomPublishedGroupPreview>>

function RandomFranchiseStrip({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <div className={`archive-scrollbar flex gap-4 overflow-x-auto pb-1 md:overflow-visible ${HOME_CARD_SIZE}`}>
        {children}
      </div>
    </div>
  )
}

export function RandomFranchiseSectionFallback() {
  return (
    <section className="archive-paper archive-panel overflow-hidden p-4 sm:p-5" aria-hidden="true">
      <div className="mb-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Layers3 className="size-5 text-red-950/70" aria-hidden="true" />
          <h2 className="media-carrier-font-pc-steam text-2xl leading-none text-stone-950">Случайная серия или тег</h2>
        </div>
      </div>
      <RandomFranchiseStrip>
        {homeCardVisibility.map((visibility, index) => (
          <div key={index} className={`aspect-[2/3] w-(--feed-card-width) shrink-0 rounded-md bg-stone-200/40 ${visibility}`} />
        ))}
      </RandomFranchiseStrip>
    </section>
  )
}

export async function RandomFranchiseSection({
  promise,
  mediaTypes,
}: {
  promise: Promise<RandomFranchisePreview>
  mediaTypes: readonly MediaTypeOption[]
}) {
  const preview = await promise

  if (!preview) {
    return (
      <section className="archive-paper archive-panel p-4 sm:p-5" data-seasonal-surface="series" aria-labelledby="main-random-series-title">
        <div className="flex items-center gap-2">
          <Layers3 className="size-5 text-red-950/70" aria-hidden="true" />
          <h2 id="main-random-series-title" className="media-carrier-font-pc-steam text-2xl leading-none text-stone-950">
            Случайная серия или тег
          </h2>
        </div>
        <p className="py-12 text-center font-mono text-xs uppercase tracking-wider text-stone-500">
          Здесь появится серия или тег с пятью или более записями.
        </p>
      </section>
    )
  }

  const isTag = preview.group.kind === "tag"
  const Icon = isTag ? Tag : Layers3
  const tiles = preview.items.map((item) => ({
    currentAuthorScore: item.currentAuthorScore,
    href: `/media/${item.code}`,
    item,
    key: item.id,
  }))

  return (
    <TileRatingScope>
    <section className="archive-paper archive-panel overflow-hidden p-4 sm:p-5" data-seasonal-surface="series" aria-labelledby="main-random-series-title">
      <div className="mb-3 flex min-w-0 items-start gap-2 md:items-center">
        <Icon className="size-5 shrink-0 text-red-950/70" aria-hidden="true" />
        <h2
          id="main-random-series-title"
          className="flex min-w-0 flex-col items-start gap-1 media-carrier-font-pc-steam text-2xl leading-none text-stone-950 md:flex-row md:items-baseline md:gap-2"
        >
          <span className="shrink-0">{isTag ? "Случайный тег" : "Случайная серия"}</span>
          <Link
            href={`/archive?${preview.group.kind}=${encodeURIComponent(preview.group.code)}`}
            className="min-w-0 break-words text-xl underline decoration-stone-400 underline-offset-4 hover:decoration-red-950 hover:text-red-950 md:truncate md:text-2xl"
          >
            {preview.group.title}
          </Link>
        </h2>
      </div>
      <RandomFranchiseStrip>
        {tiles.slice(0, homeCardVisibility.length).map((descriptor, index) => (
          <div
            key={descriptor.key}
            className={`flex w-(--feed-card-width) shrink-0 flex-col gap-1.5 ${homeCardVisibility[index]}`}
          >
            <RateableMediaItemTile
              currentAuthorScore={descriptor.currentAuthorScore}
              href={descriptor.href}
              item={descriptor.item}
            />
            <p className="min-h-5 truncate pl-[11px] text-xs leading-5 text-stone-500">
              {[getMediaTypeLabel(descriptor.item.mediaType, mediaTypes), descriptor.item.releaseYear].filter(value => value !== null && value !== undefined && value !== "").join(" · ")}
            </p>
          </div>
        ))}
      </RandomFranchiseStrip>
    </section>
    </TileRatingScope>
  )
}
