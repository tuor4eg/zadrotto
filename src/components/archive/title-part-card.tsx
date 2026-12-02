"use client";

import Link from "next/link";
import { PartsPendingBadge } from "./parts-pending-badge";
import { MediaItemTile } from "@/app/media-item-tile";
import { ImageViewerDialog } from "@/components/ui/image-viewer";
import type { TitlePartView } from "@/db/queries/title-parts";
import { formatPluralCount } from "@/lib/media/media-item-summary";
import { getTitlePartLabel, isTitlePartRateable, isTitlePartReviewable } from "@/lib/media/title-parts";
import { getAlbumTracklist, formatTrackDuration, type AlbumTrack } from "@/lib/media/album-tracklist";
import { getMusicReleaseTypeLabel } from "@/lib/media/music-release-types";
import { getSeasonEpisodes, isTmdbSeasonEpisodesPart, isSeasonEpisodesPending, formatSeasonEpisodeDuration, type SeasonEpisode } from "@/lib/media/season-episodes";
import type { MediaType } from "@/lib/media/types";

export function TitlePartCard({ part, mediaType, myRating, onRate, onDescribe, onView }: {
  part: TitlePartView;
  mediaType: MediaType;
  myRating: number | null;
  onRate: () => void;
  onDescribe: () => void;
  onView?: () => void;
}) {
  const tracks = part.type === "album" ? getAlbumTracklist(part.facts) : null;
  const tmdbSeason = isTmdbSeasonEpisodesPart(mediaType, part);
  const episodes = tmdbSeason ? getSeasonEpisodes(part.facts, { seriesId: part.titleSourceExternalId, seasonId: part.externalId, seasonNumber: part.number }) : null;
  const episodeCount = episodes?.length ?? part.episodeCount;
  const pending = mediaType === "music" && part.type === "album" && tracks === null || isSeasonEpisodesPending(mediaType, part);
  const releaseType = part.type === "album" ? getMusicReleaseTypeLabel(part.facts) : null;
  const trackCount = tracks?.length ?? part.episodeCount;
  const rateable = isTitlePartRateable(part);
  const label = getTitlePartLabel(part);
  const numberedLabel = getTitlePartLabel({ ...part, name: null });
  return <article className="min-w-0 [&>button]:w-full">
    <MediaItemTile
      item={{
        id: part.id,
        code: `part-${part.id}`,
        title: label,
        mediaType,
        releaseYear: part.year,
        coverUrl: part.coverUrl,
        coverThumbUrl: part.coverThumbUrl,
        averageScore: part.archiveRating,
        ratingsCount: part.ratingsCount,
      }}
      topLeftBadge={pending ? <PartsPendingBadge /> : undefined}
      subtitle={part.type !== "album" && label !== numberedLabel ? numberedLabel : undefined}
      currentAuthorScore={myRating}
      ratingDisplay={rateable ? "default" : "none"}
      onRatingClick={rateable ? onRate : undefined}
      onSelect={onView ?? (part.description?.trim() ? onDescribe : undefined)}
    />
    <p className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-xs text-stone-600">
      <span>{part.year ?? "—"}</span>
      {part.type === "album" && trackCount !== null ? (
        <span className="ml-auto">{formatPluralCount(trackCount, { one: "композиция", few: "композиции", many: "композиций" })}</span>
      ) : null}
      {part.type === "season" && rateable && episodeCount !== null ? (
        <span>{formatPluralCount(episodeCount, { one: "серия", few: "серии", many: "серий" })}</span>
      ) : null}
    </p>
    {releaseType ? <p className="mt-1 text-right text-xs text-stone-600">{releaseType}</p> : null}
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {part.description?.trim() ? (
        <button type="button" onClick={onDescribe} aria-haspopup="dialog"
          aria-label={`Описание: ${label}`} className="underline decoration-stone-400 underline-offset-4">Описание</button>
      ) : null}
      {isTitlePartReviewable(part) ? <Link className="underline decoration-stone-400 underline-offset-4"
        href={part.myReviewId ? `/reviews/${part.myReviewId}` : `/reviews/new?mediaItemId=${part.mediaItemId}&partId=${part.id}`}>
        {part.myReviewId ? "Моя рецензия" : "Написать рецензию"}
      </Link> : null}
    </div>
  </article>;
}

export function canViewTitlePart(mediaType: MediaType, part: TitlePartView) {
  return Boolean(part.coverUrl ?? part.coverThumbUrl) || part.type === "album" || isTmdbSeasonEpisodesPart(mediaType, part);
}

export function TitlePartViewer({ part, mediaType, ...controls }: {
  part: TitlePartView;
  mediaType: MediaType;
} & Pick<React.ComponentProps<typeof ImageViewerDialog>, "navigation" | "onClose">) {
  const title = getTitlePartLabel(part);
  const sideContent = part.type === "album" ? <AlbumTracklist title={title} tracks={getAlbumTracklist(part.facts)} />
    : isTmdbSeasonEpisodesPart(mediaType, part) ? <SeasonEpisodes title={title} episodes={getSeasonEpisodes(part.facts, {
      seriesId: part.titleSourceExternalId, seasonId: part.externalId, seasonNumber: part.number,
    })} /> : undefined;

  return <ImageViewerDialog {...controls} contentKey={part.id} title={title}
    src={part.coverUrl ?? part.coverThumbUrl ?? undefined} alt={`Обложка: ${title}`} sideContent={sideContent} />;
}

function AlbumTracklist({ title, tracks }: { title: string; tracks: AlbumTrack[] | null }) {
  const multidisc = tracks !== null && new Set(tracks.map(track => track.disc)).size > 1;
  return <section aria-label="Список композиций">
    <h3 className="text-xl font-semibold">{title}</h3>
    <p className="mt-1 text-sm text-stone-400">Композиции</p>
    {tracks === null ? <p className="mt-4 text-sm text-stone-300">Треклист ещё не загружен.</p>
      : tracks.length === 0 ? <p className="mt-4 text-sm text-stone-300">В этом издании нет композиций.</p>
        : <ol className="mt-4 space-y-1">
          {tracks.map((track, index) => <li key={track.trackMbid}>
            {multidisc && (index === 0 || tracks[index - 1].disc !== track.disc)
              ? <h4 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-stone-400">Диск {track.disc}</h4> : null}
            <div className="flex items-baseline gap-3 py-1.5 text-sm">
              <span className="min-w-6 shrink-0 text-stone-400">{track.number}</span>
              <span className="min-w-0 flex-1 break-words">{track.title}</span>
              <span className="shrink-0 tabular-nums text-stone-400">{formatTrackDuration(track.durationMs)}</span>
            </div>
          </li>)}
        </ol>}
  </section>;
}

function SeasonEpisodes({ title, episodes }: { title: string; episodes: SeasonEpisode[] | null }) {
  return <section aria-label="Список серий">
    <h3 className="text-xl font-semibold">{title}</h3>
    <p className="mt-1 text-sm text-stone-400">Серии</p>
    {episodes === null ? <p className="mt-4 text-sm text-stone-300">Список серий ещё не загружен.</p>
      : episodes.length === 0 ? <p className="mt-4 text-sm text-stone-300">В этом сезоне нет серий.</p>
        : <ol className="mt-4 space-y-1">
          {episodes.map(episode => <li key={episode.id} className="flex items-baseline gap-3 py-1.5 text-sm">
            <span className="min-w-6 shrink-0 text-stone-400">{episode.number}</span>
            <span className="min-w-0 flex-1 break-words">{episode.name}</span>
            <span className="shrink-0 tabular-nums text-stone-400">{formatSeasonEpisodeDuration(episode.runtimeMinutes)}</span>
          </li>)}
        </ol>}
  </section>;
}
