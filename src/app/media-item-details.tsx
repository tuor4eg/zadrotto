import type { CoverAttribution } from "@/lib/covers/types";
import { MangaCreatorDetailsFacts } from "@/components/archive/manga-creator-details-facts";
import { MusicCreatorDetailsFacts } from "@/components/archive/music-creator-details-facts";
import type { MusicCreatorWork } from "@/db/queries/music-creator-work";
import { ComicCreatorDetailsFacts } from "@/components/archive/comic-creator-details-facts";
import { RobloxDetailsFacts } from "@/components/archive/roblox-details-facts";
import { RobloxCreatorDetails } from "@/components/archive/roblox-creator-details";
import { AnimeCreatorDetailsFacts } from "@/components/archive/anime-creator-details-facts";
import type { AnimeCreatorDisplay } from "@/db/queries/anilist-creator-display";
import { SeriesCreatorDetailsFacts } from "@/components/archive/series-creator-details-facts";
import type { SeriesCreatorDisplay } from "@/db/queries/tmdb-series-display";
import { MediaItemPlatformLinks } from "@/components/archive/media-item-platform-links";
import type { MediaItemPlatform } from "@/lib/media/platforms";
import { MediaItemWriterLinks, type WriterCreatorLink } from "@/components/archive/media-item-creator-links";
import { resolveMediaItemDisplayTitles } from "@/lib/media/display-titles";
import { Fragment } from "react";
import Link from "next/link";

import { MediaCarrierDisplayTitle } from "@/app/media-carrier-display-title";
import { ArchiveCover } from "@/app/media-item-tile";
import { RateableMediaItemTile, TileRatingScope } from "@/components/archive/tile-rating-scope";
import { ArchiveRatingPanel } from "@/app/media-rating-panel";
import { ArchiveNote } from "@/components/archive/archive-note";
import { CoverSourceAttribution } from "@/components/archive/cover-source-attribution";
import { GameCompanyDetailsFacts, type GameCompanyDisplay } from "@/components/archive/game-company-details-facts";
import { FilmDirectorDetailsFacts } from "@/components/archive/film-director-details-facts";
import type { FilmDirectorDisplay } from "@/db/queries/tmdb-director-display";
import { FilmCompanyDetailsFacts } from "@/components/archive/film-company-details-facts";
import type { FilmCompanyDisplay } from "@/db/queries/tmdb-company-display";
import { BoardgameDetailsFacts } from "@/components/archive/boardgame-details-facts";
import { MediaItemGenreLinks } from "@/components/archive/media-item-genre-links";
import { MediaItemFranchiseLinks } from "@/components/archive/media-item-franchise-links";
import { ImageViewer } from "@/components/ui/image-viewer";
import type { MediaItemFranchiseLink } from "@/db/queries/media-items";
import type { EntryRoleCreatorLink } from "@/db/queries/creators";
import {
  getMediaCarrierDetailViewportClassName,
  getMediaCarrierFrame,
  MEDIA_IDENTITY_FONT_CLASS_NAME,
} from "@/lib/media/carrier-frame";
import { getArchiveMediaItemInfoLabels } from "@/lib/media/media-item-summary";
import { getBoardgameFactValues, getStringListFact } from "@/lib/media/metadata-facts";
import type { MediaItemGenre } from "@/lib/media/genres";
import { getMediaTypeLabel, type MediaType, type MediaTypeOption } from "@/lib/media/types";
import { formatRatingsCount, formatScore } from "@/lib/ratings/score";
import { AVERAGE_RATING_TONE_CLASS_NAMES, getRatingTone } from "@/lib/ratings/tone";

type MediaItemDetailsItem = {
  id: number;
  code: string;
  title: string;
  originalTitle: string | null;
  aliases?: string[];
  description: string | null;
  editorialSummary?: string | null;
  mediaType: MediaType;
  franchises: MediaItemFranchiseLink[];
  mediaCarrierCode?: string | null;
  releaseYear: number | null;
  metadataFacts?: Record<string, unknown> | null;
  genres: MediaItemGenre[];
  platforms?: MediaItemPlatform[];
  writerCreators?: WriterCreatorLink[];
  entryCreators?: EntryRoleCreatorLink[];
  musicCreatorWork?: MusicCreatorWork[];
  comicArtistWork?: { creatorId: number; work: string[] }[];
  gameCompanies?: GameCompanyDisplay[];
  filmCompanies?: FilmCompanyDisplay[];
  filmDirectors?: FilmDirectorDisplay[];
  seriesCreators?: SeriesCreatorDisplay;
  animeCreators?: AnimeCreatorDisplay;
  hasUnifiedGenres?: boolean;
  coverUrl: string | null;
  coverSourceProvider?: string | null;
  coverSourcePageUrl?: string | null;
  coverAttribution?: CoverAttribution | null;
  averageScore: number | null;
  ratingsCount: number;
};

type RelatedMediaItem = {
  averageScore: number | null;
  id: number;
  code: string;
  title: string;
  mediaType: MediaType;
  mediaCarrierCode?: string | null;
  releaseYear: number | null;
  coverUrl: string | null;
  ratingsCount: number;
  currentAuthorScore: number | null;
};

type RelatedFranchiseSection = {
  franchise: Pick<MediaItemDetailsItem["franchises"][number], "id" | "code" | "title">;
  items: RelatedMediaItem[];
};

type RelatedTagSection = { tag: { id: number; code: string; title: string }; items: RelatedMediaItem[] };
type RelatedMediaSection = { key: string; title: React.ReactNode; items: RelatedMediaItem[] };

type MediaItemDetailsProps = {
  item: MediaItemDetailsItem;
  backLink?: {
    href: string;
    label: string;
    hideOnMobile?: boolean;
  };
  variant?: "default" | "archive";
  actions?: React.ReactNode;
  adjacentShelfSlot?: React.ReactNode;
  partsSlot?: React.ReactNode;
  posterPartsSlot?: React.ReactNode;
  quotesSlot?: React.ReactNode;
  reviewsSlot?: React.ReactNode;
  breadcrumbSlot?: React.ReactNode;
  meta?: React.ReactNode;
  mediaTypes: MediaTypeOption[];
  compactRatingSlot?: React.ReactNode;
  ratingSlot?: React.ReactNode;
  friendRatingsSlot?: React.ReactNode;
  titleActions?: React.ReactNode;
  noteSlot?: React.ReactNode;
  entrySourcesSlot?: React.ReactNode;
  franchiseActions?: React.ReactNode;
  tagsSlot?: React.ReactNode;
  headerActions?: React.ReactNode;
  cornerActions?: React.ReactNode;
  showFranchiseSection?: boolean;
  relatedItems?: RelatedMediaItem[];
  relatedFranchiseSections?: RelatedFranchiseSection[];
  relatedTagSections?: RelatedTagSection[];
};

function FranchiseRelatedTitle({
  franchise,
  linkClassName,
}: {
  franchise?: RelatedFranchiseSection["franchise"];
  linkClassName?: string;
}) {
  if (!franchise) {
    return <>Еще из этих серий</>;
  }

  return (
    <>
      Еще из серии{" "}
      <Link href={`/archive?series=${encodeURIComponent(franchise.code)}`} className={linkClassName}>
        {franchise.title}
      </Link>
    </>
  );
}

export function MediaItemDetails({
  item,
  backLink,
  variant = "default",
  actions,
  adjacentShelfSlot,
  partsSlot,
  posterPartsSlot,
  quotesSlot,
  reviewsSlot,
  breadcrumbSlot,
  meta,
  mediaTypes,
  compactRatingSlot,
  ratingSlot,
  friendRatingsSlot,
  titleActions,
  noteSlot,
  entrySourcesSlot,
  franchiseActions,
  tagsSlot,
  headerActions,
  cornerActions,
  showFranchiseSection = false,
  relatedItems = [],
  relatedFranchiseSections,
  relatedTagSections = [],
}: MediaItemDetailsProps) {
  const { displayTitle, displayOriginalTitle, displayAliases } = resolveMediaItemDisplayTitles(item);
  const [detailsYearLabel, ...detailsMetaLabels] = getArchiveMediaItemInfoLabels({
    ...item,
    genres: [],
    writerCreators: [],
    metadataFacts: item.mediaType === "comic" ? { ...item.metadataFacts, ...(item.entryCreators?.some(creator => creator.roleCode === "publisher") ? { publisher: null } : {}), ...(item.entryCreators?.some(creator => creator.roleCode === "screenwriter") ? { authors: [] } : {}) } : item.mediaType === "film" ? { ...item.metadataFacts, productionCompanies: [] } : item.mediaType === "series" ? { ...item.metadataFacts, networks: [], productionCompanies: [] } : item.mediaType === "anime" ? { ...item.metadataFacts, studios: [] } : item.metadataFacts,
    mediaTypeLabel: getMediaTypeLabel(item.mediaType, mediaTypes),
  });
  const resolvedRelatedFranchiseSections =
    (
      relatedFranchiseSections ??
      (item.franchises.length > 0
        ? [
            {
              franchise: item.franchises[0],
              items: relatedItems,
            },
          ]
        : [])
    ).filter((section) => section.items.length > 0);

  const relatedSections: RelatedMediaSection[] = [
    ...resolvedRelatedFranchiseSections.map(section => ({
      key: `series:${section.franchise.id}`, items: section.items,
      title: <FranchiseRelatedTitle franchise={section.franchise} linkClassName="underline decoration-stone-300 underline-offset-4 transition-colors hover:text-stone-950 hover:decoration-stone-950" />,
    })),
    ...relatedTagSections.filter(section => section.items.length > 0).map(section => ({
      key: `tag:${section.tag.id}`, items: section.items,
      title: <>Ещё под тегом <Link href={`/archive?tag=${encodeURIComponent(section.tag.code)}`} className="underline decoration-stone-300 underline-offset-4 transition-colors hover:text-stone-950 hover:decoration-stone-950">{section.tag.title}</Link></>,
    })),
  ];

  if (variant === "archive") {
    return (
      <ArchiveMediaItemDetails
        item={item}
        actions={actions}
        adjacentShelfSlot={adjacentShelfSlot}
        partsSlot={partsSlot}
        posterPartsSlot={posterPartsSlot}
        quotesSlot={quotesSlot}
        reviewsSlot={reviewsSlot}
        breadcrumbSlot={breadcrumbSlot}
        meta={meta}
        mediaTypes={mediaTypes}
        compactRatingSlot={compactRatingSlot}
        friendRatingsSlot={friendRatingsSlot}
        ratingSlot={ratingSlot}
        titleActions={titleActions}
        noteSlot={noteSlot}
        entrySourcesSlot={entrySourcesSlot}
        tagsSlot={tagsSlot}
        franchiseActions={franchiseActions}
        headerActions={headerActions}
        cornerActions={cornerActions}
        showFranchiseSection={showFranchiseSection}
        relatedSections={relatedSections}
      />
    );
  }

  const carrierFrame = getMediaCarrierFrame(item);
  const hasCarrierFrame = carrierFrame !== null;
  const isBoardgame = carrierFrame?.ratingPanelVariant === "boardgame-meeples";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        {backLink ? (
          <Link
            href={backLink.href}
            className={`w-fit border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-zinc-600 transition-colors hover:border-zinc-950 hover:text-zinc-950 ${
              backLink.hideOnMobile ? "max-sm:hidden" : ""
            }`}
          >
            {backLink.label}
          </Link>
        ) : null}
        {actions}
      </div>

      <article className="border border-zinc-300 bg-white">
        <div className="grid gap-0 md:grid-cols-[320px_minmax(0,1fr)]">
          <div className="aspect-[4/3] bg-zinc-200 md:aspect-auto md:min-h-[480px]">
            {item.coverUrl ? (
              <ImageViewer
                src={item.coverUrl}
                alt={`Обложка: ${displayTitle}`}
                title={displayTitle}
                triggerClassName={`block h-full w-full cursor-zoom-in text-left ${
                  hasCarrierFrame ? "" : "media-image-lift-trigger"
                }`}
              >
                <ArchiveCover item={{ ...item, title: displayTitle }} className="h-full w-full" />
              </ImageViewer>
            ) : (
              <ArchiveCover item={{ ...item, title: displayTitle }} className="h-full w-full" />
            )}
            <CoverSourceAttribution
              provider={item.metadataFacts?.bggItemType ? "bgg" : item.coverSourceProvider}
              pageUrl={item.coverSourcePageUrl}
              attribution={item.coverAttribution}
            />
          </div>

          <div className="flex min-h-[360px] flex-col justify-between gap-10 p-5 sm:p-8">
            <div className="flex flex-col gap-5">
              <div className="text-xs font-semibold uppercase leading-6 tracking-[0.16em] text-red-700">
                <span className="mr-2">{getMediaTypeLabel(item.mediaType, mediaTypes)}</span>
                {detailsYearLabel ? (
                  item.releaseYear ? (
                    <Link className="mr-2 underline underline-offset-4" href={`/archive?year=${item.releaseYear}&yearMode=release`}>
                      {detailsYearLabel}
                    </Link>
                  ) : <span className="mr-2">{detailsYearLabel}</span>
                ) : null}
                {detailsMetaLabels.map((label) => (
                  <span key={label} className="mr-2">{label}</span>
                ))}
                {!isBoardgame && item.genres.length > 0 ? <span className="mr-2"><MediaItemGenreLinks genres={item.genres} /></span> : null}
                {item.mediaType === "game" && item.platforms?.length ? <span className="mr-2"><MediaItemPlatformLinks platforms={item.platforms} /></span> : null}
                {item.mediaType === "book" && item.writerCreators?.length ? <div className="mt-1"><MediaItemWriterLinks creators={item.writerCreators} /></div> : null}
                {item.mediaType === "game" ? <GameCompanyDetailsFacts companies={item.gameCompanies} facts={item.metadataFacts} separatorBefore /> : null}
                {item.mediaType === "roblox" ? <><RobloxCreatorDetails creators={item.entryCreators} facts={item.metadataFacts} separatorBefore={Boolean(detailsYearLabel || detailsMetaLabels.length || item.genres.length)} /><RobloxDetailsFacts facts={item.metadataFacts} /></> : null}
                {item.mediaType === "film" ? <FilmCompanyDetailsFacts companies={item.filmCompanies} facts={item.metadataFacts} /> : null}
                {item.mediaType === "film" ? <FilmDirectorDetailsFacts directors={item.filmDirectors} /> : null}
                {item.mediaType === "series" ? <SeriesCreatorDetailsFacts creators={item.seriesCreators} facts={item.metadataFacts} /> : null}
                {item.mediaType === "anime" ? <AnimeCreatorDetailsFacts creators={item.animeCreators} facts={item.metadataFacts} /> : null}
                {item.mediaType === "manga" ? <MangaCreatorDetailsFacts creators={item.entryCreators} separatorBefore={detailsMetaLabels.length > 0 || Boolean(detailsYearLabel) || item.genres.length > 0} /> : null}
                {item.mediaType === "music" ? <MusicCreatorDetailsFacts creators={item.entryCreators} creatorWork={item.musicCreatorWork} isMusicWork={item.metadataFacts?.musicBrainzWork === true} separatorBefore={detailsMetaLabels.length > 0 || Boolean(detailsYearLabel) || item.genres.length > 0} /> : null}
                {item.mediaType === "comic" ? <ComicCreatorDetailsFacts creators={item.entryCreators} artistWork={item.comicArtistWork} separatorBefore={detailsMetaLabels.length > 0 || Boolean(detailsYearLabel) || item.genres.length > 0} /> : null}
                {isBoardgame ? <BoardgameDetailsFacts facts={item.metadataFacts} creators={item.entryCreators} genres={item.genres} hasUnifiedGenres={item.hasUnifiedGenres} separatorBefore /> : null}
                {meta}
              </div>


              <div className="flex w-full flex-wrap items-start justify-start gap-x-4 gap-y-3">
                {(item.franchises.length > 0 || (showFranchiseSection && franchiseActions)) ? (
                  <div className="flex min-w-0 flex-col gap-1 text-sm text-zinc-500 wrap-anywhere">
                    <div className="flex items-center gap-2">
                      <span className="border border-zinc-200 px-3 py-2">Серии:</span>
                      {franchiseActions}
                    </div>
                    <MediaItemFranchiseLinks
                      franchises={item.franchises}
                      containerClassName="flex flex-wrap gap-1.5"
                      className="rounded-full bg-[var(--archive-bg-end)] px-2.5 py-1 text-xs font-medium lowercase leading-5 text-stone-100 transition-colors hover:bg-[var(--archive-bg-start)] hover:text-white"
                    />
                  </div>
                ) : null}
                {tagsSlot}
              </div>

              <div className="flex flex-col gap-2">
                <h1 className="text-4xl font-semibold leading-tight text-zinc-950 sm:text-5xl">
                  {displayTitle}
                </h1>
                {titleActions}
                {displayOriginalTitle ? (
                  <p className="text-lg text-zinc-500">{displayOriginalTitle}</p>
                ) : null}
                {displayAliases.length > 0 ? (
                  <p className="text-sm text-zinc-500">
                    Также известно как: {displayAliases.join(", ")}
                  </p>
                ) : null}
                {item.description ? (
                  <p className="max-w-2xl text-base leading-7 text-zinc-600">
                    {item.description}
                  </p>
                ) : null}
                {entrySourcesSlot}
              </div>

              <div
                className={`w-fit border px-3 py-2 ${AVERAGE_RATING_TONE_CLASS_NAMES[getRatingTone(item.averageScore)]}`}
              >
                <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] opacity-70">
                  Средний рейтинг
                </span>
                <span className="mt-1 block text-2xl font-semibold tabular-nums">
                  {formatScore(item.averageScore)}
                </span>
                <span className="mt-1 block text-xs opacity-70">
                  {formatRatingsCount(item.ratingsCount)}
                </span>
              </div>

              {ratingSlot}
              {friendRatingsSlot}
              {noteSlot}
            </div>

            <div className="flex flex-col gap-4 pt-4 text-xs uppercase tracking-[0.16em] text-zinc-400">
              <div className="flex flex-col gap-2 normal-case tracking-normal">
                {adjacentShelfSlot ?? (
                  <>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.16em]">
                      Полка мнений
                    </div>
                    <div className="px-3 py-2 text-xs text-zinc-500">
                      Here be dragons
                    </div>
                  </>
                )}
              </div>

              {relatedSections.length > 0 ? (
                <div className="flex flex-col gap-2 normal-case tracking-normal">
                  {relatedSections.map((section) => (
                    <div key={section.key} className="flex flex-col gap-2">
                      <h2 className={`text-xs font-semibold uppercase leading-6 text-stone-600 ${MEDIA_IDENTITY_FONT_CLASS_NAME}`}>
                        {section.title}
                      </h2>
                      {section.items.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {section.items.map((relatedItem) => (
                            <Link
                              key={relatedItem.id}
                              href={`/media/${relatedItem.code}`}
                              className="border border-zinc-200 px-2 py-1 text-xs text-zinc-600 transition-colors hover:border-zinc-950 hover:text-zinc-950"
                            >
                              {relatedItem.title}
                              {relatedItem.releaseYear ? `, ${relatedItem.releaseYear}` : ""}
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <div className="px-3 py-2 text-xs text-zinc-500">
                          Других тайтлов серии пока нет.
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}

function ArchiveMediaItemDetails({
  item,
  actions,
  adjacentShelfSlot,
  partsSlot,
  posterPartsSlot,
  quotesSlot,
  reviewsSlot,
  breadcrumbSlot,
  meta,
  mediaTypes,
  compactRatingSlot,
  ratingSlot,
  friendRatingsSlot,
  titleActions,
  noteSlot,
  entrySourcesSlot,
  franchiseActions,
  tagsSlot,
  headerActions,
  cornerActions,
  showFranchiseSection,
  relatedSections,
}: Omit<MediaItemDetailsProps, "backLink" | "relatedItems" | "variant"> & {
  relatedSections: RelatedMediaSection[];
}) {
  const { displayTitle, displayOriginalTitle, displayAliases } = resolveMediaItemDisplayTitles(item);
  const mediaCarrierFrame = getMediaCarrierFrame(item);
  const hasCarrierFrame = mediaCarrierFrame !== null;
  const isBoardgame = mediaCarrierFrame?.ratingPanelVariant === "boardgame-meeples";
  const hasStructuredBoardgameCreators = item.metadataFacts?.bggCreators !== undefined;
  const hasBoardgameFacts = isBoardgame && (item.genres.length > 0
    || (!item.hasUnifiedGenres && getStringListFact(item.metadataFacts, "genres").length > 0)
    || item.entryCreators?.some(creator => creator.roleCode === "designer" || creator.roleCode === "artist")
    || (!hasStructuredBoardgameCreators && getStringListFact(item.metadataFacts, "artists").length > 0)
    || Object.entries(getBoardgameFactValues(item.metadataFacts)).some(([key, value]) => Boolean(value) && (key !== "authors" || !hasStructuredBoardgameCreators)));
  const ratingLabelFontClassName = mediaCarrierFrame?.labelFontClassName ?? MEDIA_IDENTITY_FONT_CLASS_NAME;
  const ratingDisplayFontClassName = mediaCarrierFrame?.displayFontClassName ?? MEDIA_IDENTITY_FONT_CLASS_NAME;
  const archiveInfoLabels = getArchiveMediaItemInfoLabels({
    ...item,
    genres: [],
    writerCreators: [],
    metadataFacts: item.mediaType === "comic" ? { ...item.metadataFacts, ...(item.entryCreators?.some(creator => creator.roleCode === "publisher") ? { publisher: null } : {}), ...(item.entryCreators?.some(creator => creator.roleCode === "screenwriter") ? { authors: [] } : {}) } : item.mediaType === "film" ? { ...item.metadataFacts, productionCompanies: [] } : item.mediaType === "series" ? { ...item.metadataFacts, networks: [], productionCompanies: [] } : item.mediaType === "anime" ? { ...item.metadataFacts, studios: [] } : item.metadataFacts,
    mediaTypeLabel: getMediaTypeLabel(item.mediaType, mediaTypes),
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}

      <article className="archive-paper archive-panel archive-panel-overflow-visible relative z-10 flex min-h-0 min-w-0 flex-1 flex-col" data-seasonal-surface="media-item-details">
        <div className={`relative z-10 grid flex-1 content-start grid-cols-[minmax(0,1fr)] ${cornerActions ? "pt-0 lg:pt-8" : "pt-8"} ${partsSlot ? "lg:content-start" : "lg:content-normal lg:grid-rows-[minmax(0,1fr)]"} ${
          posterPartsSlot ? "lg:grid-cols-[calc(444px_+_2rem)_minmax(0,1fr)]" : "lg:grid-cols-[max-content_minmax(0,1fr)]"
        }`}>
          {mediaCarrierFrame?.detailBackgroundPath ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden rounded-tr-[8px] lg:col-start-2 lg:row-start-1 lg:-top-8 lg:block"
            >
              <div
                className="absolute right-0 top-0 aspect-[4/3] w-1/2 bg-cover bg-right-top bg-no-repeat sm:w-[calc(100%-min(50%,420px))]"
                style={{
                  backgroundImage: `url(${mediaCarrierFrame.detailBackgroundPath})`,
                  maskImage: "linear-gradient(to right, transparent, black 55%), linear-gradient(to top, transparent, black 65%)",
                  maskComposite: "intersect",
                }}
              />
            </div>
          ) : null}

          <div className="contents lg:order-1 lg:block lg:min-w-0 lg:col-start-1 lg:row-start-1 lg:self-baseline">
            <div className="relative order-1 min-w-0 px-6 pt-3 sm:px-10 lg:static lg:px-8 lg:pt-0">
              {cornerActions ? <div className="relative z-40 mb-1 [&_form]:flex lg:absolute lg:left-8 lg:top-3 lg:mb-0">{cornerActions}</div> : null}
              <div
                className={`${MEDIA_IDENTITY_FONT_CLASS_NAME} flex min-w-0 items-center gap-3 text-sm leading-7 text-stone-950`}
              >
                {breadcrumbSlot}
                {headerActions ? <div className="mr-10 shrink-0 sm:mr-0">{headerActions}</div> : null}
              </div>
            </div>

          <div className={`contents lg:relative lg:block lg:min-w-0 lg:pb-6 lg:pl-6 ${posterPartsSlot ? "" : "lg:pr-6"}`}>
            <div className="relative order-2 min-w-0 px-6 pb-6 sm:px-8 lg:px-0 lg:pb-0">
              <div
                className={
                  hasCarrierFrame
                    ? `mt-6 w-full max-w-full sm:ml-2 ${posterPartsSlot ? "sm:max-w-[444px]" : "sm:max-w-[420px]"}`
                    : "mt-6 max-w-[360px] sm:ml-2 lg:w-max"
                }
              >
                <div
                  className={
                    hasCarrierFrame
                      ? ""
                      : "rounded-md border border-stone-400 bg-stone-950 p-2 shadow-2xl shadow-stone-950/25"
                  }
                >
                  <div
                    className={
                      hasCarrierFrame
                        ? ""
                        : "rounded-sm border border-stone-700 bg-stone-900 p-3"
                    }
                  >
                    {!hasCarrierFrame ? (
                      <div className="mb-3 font-mono text-xs uppercase tracking-[0.18em] text-stone-200">
                        Archive cover
                      </div>
                    ) : null}
                    <div
                      className={
                        hasCarrierFrame
                          ? `relative max-w-full ${getMediaCarrierDetailViewportClassName(mediaCarrierFrame)} overflow-visible rounded-sm`
                          : "relative aspect-[3/4] w-[360px] max-w-full overflow-hidden rounded-sm bg-stone-800"
                      }
                    >
                      {item.coverUrl ? (
                        <ImageViewer
                          src={item.coverUrl}
                          alt={`Обложка: ${displayTitle}`}
                          title={displayTitle}
                          triggerClassName={`block h-full w-full cursor-zoom-in text-left ${
                            hasCarrierFrame ? "" : "media-image-lift-trigger"
                          }`}
                        >
                          <ArchiveCover
                            carrierFrameSize={hasCarrierFrame ? "detail" : "default"}
                            item={{ ...item, title: displayTitle }}
                            className="h-full w-full"
                          />
                        </ImageViewer>
                      ) : (
                        <ArchiveCover
                          carrierFrameSize={hasCarrierFrame ? "detail" : "default"}
                          item={{ ...item, title: displayTitle }}
                          className="h-full w-full"
                        />
                      )}
                      {!item.coverUrl && !hasCarrierFrame ? (
                        <div className="pointer-events-none absolute inset-0 grid place-items-center px-4">
                          <span className="rounded-sm bg-stone-50/60 px-3 py-2 text-center font-mono text-xs font-semibold uppercase tracking-[0.18em] text-stone-900/75 shadow-[0_1px_0_rgba(255,255,255,0.45)]">
                            Нет изображения
                          </span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
                <CoverSourceAttribution
                  provider={item.metadataFacts?.bggItemType ? "bgg" : item.coverSourceProvider}
                  pageUrl={item.coverSourcePageUrl}
                  attribution={item.coverAttribution}
                />
                {quotesSlot && <div className="[contain:inline-size]">{quotesSlot}</div>}
              </div>
            </div>
            {posterPartsSlot ? (
              <div className="order-5 w-full min-w-0 px-6 pb-6 sm:px-8 lg:px-0 lg:pb-0">
                <div className="w-full sm:ml-2 sm:max-w-[444px] lg:mt-5 lg:w-[444px]">
                  {posterPartsSlot}
                </div>
              </div>
            ) : null}
            {!partsSlot && reviewsSlot ? (
              <div className="order-5 w-full min-w-0 px-6 pb-6 sm:px-8 lg:px-0 lg:pb-0">
                <div className="mt-5 w-full max-w-[420px] sm:ml-2">
                  {reviewsSlot}
                </div>
              </div>
            ) : null}
            {adjacentShelfSlot ? (
              <div className="order-5 px-6 pb-6 sm:px-8 lg:px-0 lg:pb-0">
                <div className="mt-7 w-full max-w-full sm:ml-2 sm:max-w-[420px]">
                  {adjacentShelfSlot}
                </div>
              </div>
            ) : null}
          </div>
          </div>

          <div className="contents lg:col-start-2 lg:row-start-1 lg:flex lg:min-w-0 lg:flex-col lg:self-baseline">
          <div
            className={
              mediaCarrierFrame
                ? `${MEDIA_IDENTITY_FONT_CLASS_NAME} order-3 min-w-0 px-6 text-2xl leading-[1.55] text-stone-950 sm:px-8 sm:text-4xl`
                : `${MEDIA_IDENTITY_FONT_CLASS_NAME} order-3 min-w-0 px-6 text-4xl leading-none text-stone-950 sm:px-8 sm:text-6xl`
            }
          >
            <div className="w-full break-words lg:max-w-[584px]">
              <MediaCarrierDisplayTitle title={displayTitle} frame={mediaCarrierFrame} />
            </div>
          </div>

          <div className={`order-4 flex flex-col justify-between gap-8 px-6 pb-6 pt-0 sm:px-8 sm:pb-8 sm:pt-0 lg:flex-1 ${partsSlot ? "" : "lg:min-h-[560px]"}`}>
            <div>
              <div className="w-full max-w-[584px] pr-16 sm:pr-20 lg:pr-0">
                {titleActions}
                {displayOriginalTitle ? (
                  <div className={`mt-3 ${ratingLabelFontClassName} text-xs uppercase leading-6 text-stone-700`}>
                    {displayOriginalTitle}
                  </div>
                ) : null}
                {displayAliases.length > 0 ? (
                  <div className={`mt-5 ${ratingLabelFontClassName} text-xs leading-6 text-stone-600`}>
                    Также известно как: {displayAliases.join(", ")}
                  </div>
                ) : null}
              </div>

              <div className={`mt-5 w-full ${MEDIA_IDENTITY_FONT_CLASS_NAME} text-xs leading-6 text-stone-800 lg:max-w-[584px]`}>
                {archiveInfoLabels.map((label, index) => (
                  <Fragment key={`${label}-${index}`}>
                    {index > 0 ? <span className="mx-1.5">•</span> : null}
                    {index === 0 && item.releaseYear ? (
                      <Link className="break-words underline underline-offset-4 hover:text-stone-950" href={`/archive?year=${item.releaseYear}&yearMode=release`}>
                        {label}
                      </Link>
                    ) : <span className="break-words">{label}</span>}
                  </Fragment>
                ))}
                {item.mediaType === "book" && item.writerCreators?.length ? <>
                  {archiveInfoLabels.length > 0 ? <span className="mx-1.5">•</span> : null}
                  <MediaItemWriterLinks creators={item.writerCreators} />
                </> : null}
                {!isBoardgame && item.genres.length > 0 ? <>
                  {archiveInfoLabels.length > 0 ? <span className="mx-1.5">•</span> : null}
                  <MediaItemGenreLinks genres={item.genres} />
                </> : null}
                {item.mediaType === "game" && item.platforms?.length ? <><span className="mx-1.5">•</span><MediaItemPlatformLinks platforms={item.platforms} /></> : null}
                {item.mediaType === "game" ? <GameCompanyDetailsFacts companies={item.gameCompanies} facts={item.metadataFacts} separatorBefore /> : null}
                {item.mediaType === "roblox" ? <><RobloxCreatorDetails creators={item.entryCreators} facts={item.metadataFacts} separatorBefore={archiveInfoLabels.length > 0 || item.genres.length > 0} /><RobloxDetailsFacts facts={item.metadataFacts} /></> : null}
                {item.mediaType === "film" ? <FilmCompanyDetailsFacts companies={item.filmCompanies} facts={item.metadataFacts} /> : null}
                {item.mediaType === "film" ? <FilmDirectorDetailsFacts directors={item.filmDirectors} /> : null}
                {item.mediaType === "series" ? <SeriesCreatorDetailsFacts creators={item.seriesCreators} facts={item.metadataFacts} /> : null}
                {item.mediaType === "anime" ? <AnimeCreatorDetailsFacts creators={item.animeCreators} facts={item.metadataFacts} /> : null}
                {item.mediaType === "manga" ? <MangaCreatorDetailsFacts creators={item.entryCreators} separatorBefore={archiveInfoLabels.length > 0 || item.genres.length > 0} /> : null}
                {item.mediaType === "music" ? <MusicCreatorDetailsFacts creators={item.entryCreators} creatorWork={item.musicCreatorWork} isMusicWork={item.metadataFacts?.musicBrainzWork === true} separatorBefore={archiveInfoLabels.length > 0 || item.genres.length > 0} /> : null}
                {item.mediaType === "comic" ? <ComicCreatorDetailsFacts creators={item.entryCreators} artistWork={item.comicArtistWork} separatorBefore={archiveInfoLabels.length > 0 || item.genres.length > 0} /> : null}
                {isBoardgame ? <BoardgameDetailsFacts facts={item.metadataFacts} creators={item.entryCreators} genres={item.genres} hasUnifiedGenres={item.hasUnifiedGenres} separatorBefore={archiveInfoLabels.length > 0} /> : null}
                {meta && (archiveInfoLabels.length > 0 || hasBoardgameFacts || (!isBoardgame && item.genres.length > 0)) ? <span className="mx-1.5">•</span> : null}
                {meta}
              </div>


              <div className="mt-5 flex w-full flex-wrap items-start justify-start gap-x-4 gap-y-3 lg:max-w-[584px]">
                {(item.franchises.length > 0 || (showFranchiseSection && franchiseActions)) ? (
                  <dl className="min-w-0 text-sm leading-6 text-stone-800 wrap-anywhere">
                    <div>
                      <dt className="flex items-center gap-2 text-xs font-semibold uppercase leading-6 text-stone-600">
                        <span className={MEDIA_IDENTITY_FONT_CLASS_NAME}>Серии</span>
                        {franchiseActions}
                      </dt>
                      <dd className="mt-1">
                        <MediaItemFranchiseLinks
                          franchises={item.franchises}
                          containerClassName="flex flex-wrap gap-1.5"
                          className="rounded-full bg-[var(--archive-bg-end)] px-2.5 py-1 text-xs font-medium lowercase leading-5 text-stone-100 transition-colors hover:bg-[var(--archive-bg-start)] hover:text-white"
                        />
                      </dd>
                    </div>
                  </dl>
                ) : null}
                {tagsSlot}
              </div>

              <div className="mt-6 grid min-w-0 grid-cols-2 items-stretch gap-2 sm:hidden">
                <div className="h-full min-w-0">
                  <ArchiveRatingPanel
                    compact
                    displayFontClassName={ratingDisplayFontClassName}
                    label="Оценка архива"
                    labelFontClassName={ratingLabelFontClassName}
                    ratingPanelVariant={mediaCarrierFrame?.ratingPanelVariant}
                    ratingsCount={item.ratingsCount}
                    score={item.averageScore}
                  />
                </div>

                <div className="h-full min-w-0">
                  {compactRatingSlot ?? ratingSlot ?? (
                    <div className="h-full rounded-md border border-stone-300/80 bg-stone-50/45 p-2 text-center">
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-stone-500">
                        Оценок
                      </div>
                      <div className="mt-1 font-serif text-3xl tabular-nums text-stone-950">
                        {item.ratingsCount}
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-stone-500">
                        {formatRatingsCount(item.ratingsCount)}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-6 hidden w-full min-w-0 max-w-[584px] gap-3 sm:grid sm:grid-cols-2">
                <div className="min-w-0">
                  <ArchiveRatingPanel
                    displayFontClassName={ratingDisplayFontClassName}
                    label="Оценка архива"
                    labelFontClassName={ratingLabelFontClassName}
                    ratingPanelVariant={mediaCarrierFrame?.ratingPanelVariant}
                    ratingsCount={item.ratingsCount}
                    score={item.averageScore}
                  />
                </div>

                <div className="min-w-0">
                  {ratingSlot ?? (
                    <div className="rounded-md border border-stone-300/80 bg-stone-50/45 p-4 text-center">
                      <div className="font-mono text-xs uppercase tracking-[0.14em] text-stone-500">
                        Оценок
                      </div>
                      <div className="mt-2 font-serif text-5xl tabular-nums text-stone-950">
                        {item.ratingsCount}
                      </div>
                      <div className="mt-2 font-mono text-xs text-stone-500">
                        {formatRatingsCount(item.ratingsCount)}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {friendRatingsSlot}

              {item.description?.trim() ? (
                <div className="-mx-6 mt-6 w-[calc(100%+3rem)] sm:mx-0 sm:w-full sm:max-w-[584px]">
                  <ArchiveNote heading={item.mediaType === "music" ? "Об исполнителе" : undefined} text={item.description} maxWidthClassName="max-w-none" collapsible={!item.editorialSummary} />
                </div>
              ) : null}

              {!partsSlot && entrySourcesSlot ? (
                <div className="mt-5 w-full min-w-0">{entrySourcesSlot}</div>
              ) : null}

              {noteSlot ? <div className="mt-6 flex flex-col gap-3">{noteSlot}</div> : null}
            </div>
          </div>

          </div>

          {partsSlot ? (
            <div className="order-5 flex w-full min-w-0 flex-col gap-8 px-6 py-6 sm:px-8 lg:col-span-2 lg:row-start-2 lg:grid lg:grid-cols-subgrid lg:gap-x-0 lg:px-0">
              <div className="min-w-0 lg:col-span-2 lg:px-8">{partsSlot}</div>
              {entrySourcesSlot || reviewsSlot ? (
                <div className="grid min-w-0 items-start gap-y-8 lg:col-span-2 lg:grid-cols-subgrid">
                  {entrySourcesSlot ? (
                    <div className="min-w-0 lg:col-start-2 lg:row-start-1 lg:px-8">
                      {entrySourcesSlot}
                    </div>
                  ) : null}
                  {reviewsSlot ? (
                    <div className="min-w-0 lg:col-start-1 lg:row-start-1 lg:px-8">
                      <div className="w-full min-w-0 max-w-[420px]">{reviewsSlot}</div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {relatedSections.length > 0 ? (
            <TileRatingScope>
            <div className={`order-6 flex flex-col gap-6 px-6 pb-6 sm:px-8 sm:pb-8 lg:col-span-2 ${partsSlot ? "pt-6 sm:pt-8 lg:row-start-3" : "lg:row-start-2"}`}>
              <div className="flex flex-col gap-6">
                {relatedSections.map((section) => (
                  <section key={section.key}>
                    <h2 className={`text-xs font-semibold uppercase leading-6 text-stone-600 ${MEDIA_IDENTITY_FONT_CLASS_NAME}`}>
                      {section.title}
                    </h2>
                    {section.items.length > 0 ? (
                      <div className="mt-4 grid grid-cols-3 content-start gap-2.5 [&>*:nth-child(n+4)]:hidden md:grid-cols-4 md:[&>*:nth-child(n+4)]:block md:[&>*:nth-child(n+5)]:hidden xl:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] xl:[&>*:nth-child(n+5)]:block">
                        {section.items.map((relatedItem) => (
                          <RateableMediaItemTile
                            key={relatedItem.id}
                            currentAuthorScore={relatedItem.currentAuthorScore}
                            item={relatedItem}
                            href={`/media/${relatedItem.code}`}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="mt-4 px-4 py-5 font-mono text-sm text-stone-500">
                        Других тайтлов серии пока нет.
                      </div>
                    )}
                  </section>
                ))}
              </div>
            </div>
            </TileRatingScope>
          ) : null}
        </div>
      </article>
    </div>
  );
}
