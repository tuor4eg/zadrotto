"use client";

import { MediaItemTags } from "@/components/archive/media-item-tags";

import { resolveMediaItemDisplayTitles } from "@/lib/media/display-titles";
import { Fragment } from "react";
import Link from "next/link";
import { FolderOpen } from "lucide-react";

import { MediaCarrierDisplayTitle } from "@/app/media-carrier-display-title";
import { AuthorMediaStatusControls } from "@/app/author-media-status-controls";
import { MediaItemRatingDialog } from "@/app/media-item-rating-dialog";
import { MediaItemFranchiseSuggestionDialog } from "@/app/media-item-franchise-suggestion-dialog";
import { ArchiveCover } from "@/app/media-item-tile";
import { ArchiveRatingPanel } from "@/app/media-rating-panel";
import { AdminEntityEditLink } from "@/components/archive/admin-entity-edit-link";
import { CoverSourceAttribution } from "@/components/archive/cover-source-attribution";
import { MediaItemCreatorLinks, MediaItemWriterLinks } from "@/components/archive/media-item-creator-links";
import { CreatorRoleIcon } from "@/components/archive/creator-role-icon";
import { BoardgameDetailsFacts } from "@/components/archive/boardgame-details-facts";
import { MediaItemFranchiseLinks } from "@/components/archive/media-item-franchise-links";
import { buttonVariants } from "@/components/ui/button";
import { ImageViewer } from "@/components/ui/image-viewer";
import type { SearchableFranchiseOption } from "@/components/ui/searchable-franchise-select";
import type { CatalogMediaItem } from "@/db/queries/media-items";
import { cn } from "@/lib/common/utils";
import { getMediaCarrierFrame, MEDIA_IDENTITY_FONT_CLASS_NAME } from "@/lib/media/carrier-frame";
import { mapFranchiseSuggestionOptions } from "@/lib/media/franchise-suggestion-options";
import { getMediaItemSummaryParts } from "@/lib/media/media-item-summary";
import { formatAuthorsFact, getDateFactYear, getStringListFact } from "@/lib/media/metadata-facts";
import { getMediaTypeLabel, type MediaTypeOption } from "@/lib/media/types";
import { isQuizMediaTypeAllowed } from "@/lib/quizzes/model";
import { QuizGuessButton } from "@/components/quizzes/quiz-guess-button";
import type { ActiveQuizContext } from "@/lib/quizzes/model";
import { useDemoProfile } from "@/lib/user-state/use-demo-profile";

type MediaCatalogPreviewProps = {
  canPublishFranchisesWithoutReview: boolean;
  canSuggestFranchises: boolean;
  canManageFranchises?: boolean;
  currentAdmin: boolean;
  currentAuthor: {
    name: string;
    code: string;
  } | null;
  franchises: SearchableFranchiseOption[];
  item: CatalogMediaItem | null;
  mediaTypes: MediaTypeOption[];
  ratingOpenRequestKey?: number | null;
  activeQuiz: ActiveQuizContext | null;
};

export function MediaCatalogPreview({
  activeQuiz,
  canSuggestFranchises,
  canManageFranchises = false,
  currentAdmin,
  currentAuthor,
  franchises,
  item,
  mediaTypes,
  ratingOpenRequestKey,
}: MediaCatalogPreviewProps) {
  const demoProfile = useDemoProfile();
  const isDemo = Boolean(
    !currentAuthor && demoProfile && demoProfile.import.importedAt == null,
  );

  if (!item) {
    return (
      <div className="grid min-h-[420px] place-items-center p-6 text-sm text-stone-600">
        Ничего не найдено
      </div>
    );
  }

  const { displayTitle, displayOriginalTitle } = resolveMediaItemDisplayTitles(item);
  const mediaCarrierFrame = getMediaCarrierFrame(item);
  const hasCarrierFrame = mediaCarrierFrame !== null;
  const ratingLabelFontClassName = mediaCarrierFrame?.labelFontClassName ?? MEDIA_IDENTITY_FONT_CLASS_NAME;
  const ratingDisplayFontClassName = mediaCarrierFrame?.displayFontClassName ?? MEDIA_IDENTITY_FONT_CLASS_NAME;
  const firstFranchiseCode = item.franchises[0]?.code ?? null;
  const yearLabel = item.releaseYear
    ? String(item.releaseYear)
    : item.mediaType === "roblox"
      ? getDateFactYear(item.metadataFacts, "createdAt")
      : null;
  const runtimeMinutes = item.mediaType === "film"
    ? item.metadataFacts?.runtimeMinutes
    : null;
  const metaItems = item.mediaType === "music" ? getMediaItemSummaryParts({
    ...item, metadataFacts: { ...item.metadataFacts, albumCount: undefined }, mediaTypeLabel: getMediaTypeLabel(item.mediaType, mediaTypes).toLowerCase(),
  }) : [
    getMediaTypeLabel(item.mediaType, mediaTypes).toLowerCase(),
    yearLabel,
    typeof runtimeMinutes === "number" && Number.isInteger(runtimeMinutes) && runtimeMinutes > 0 ? `${runtimeMinutes} мин.` : null,
    item.mediaType === "book" || item.mediaType === "boardgame" ? null : formatAuthorsFact(item.metadataFacts),
  ].filter((value): value is string => Boolean(value));
  const franchiseAction = currentAuthor && canManageFranchises ? (
    <MediaItemFranchiseSuggestionDialog
      assignedFranchises={item.franchises}
      canSuggestFranchises={canSuggestFranchises}
      franchises={mapFranchiseSuggestionOptions(franchises, item.franchiseLinkStatuses)}
      mediaItemCode={item.code}
      mediaItemId={item.id}
      triggerTooltipPortal
      franchiseSuggestionInput={{
        title: item.title,
        originalTitle: item.originalTitle,
        aliases: item.aliases,
        description: item.description,
        mediaType: item.mediaType,
        mediaTypeLabel: getMediaTypeLabel(item.mediaType, mediaTypes),
        releaseYear: item.releaseYear,
        mediaCarrier: item.mediaCarrierName,
        metadata: item.metadataFacts ?? {},
      }}
    />
  ) : null;
  const showSeriesSection = item.franchises.length > 0 || Boolean(franchiseAction);

  return (
    <div className="flex min-w-0 flex-1 p-3 sm:p-4">
      <div className="flex min-w-0 flex-1 flex-col p-3 sm:p-4">
        <div
          className={
            hasCarrierFrame
              ? "overflow-visible rounded-sm"
              : "mx-auto w-full max-w-[13rem] overflow-hidden rounded-sm border border-stone-400 bg-stone-950 p-1.5 shadow-xl shadow-stone-950/20"
          }
        >
          <div
            className={
              hasCarrierFrame
                ? `relative mx-auto ${
                    mediaCarrierFrame.compactViewportClassName ??
                    mediaCarrierFrame.viewportClassName ??
                    mediaCarrierFrame.aspectRatioClassName
                  } overflow-visible rounded-sm`
                : "relative aspect-[2/3] overflow-hidden rounded-sm bg-stone-800"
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
                  carrierFrameSize="compact"
                  item={{ ...item, title: displayTitle }}
                  className="h-full w-full"
                />
              </ImageViewer>
            ) : (
              <ArchiveCover
                carrierFrameSize="compact"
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
        <CoverSourceAttribution
          provider={item.coverSourceProvider}
          pageUrl={item.coverSourcePageUrl}
          attribution={item.coverAttribution}
        />

        <div className={`mt-3 ${MEDIA_IDENTITY_FONT_CLASS_NAME} text-2xl leading-tight text-stone-950`}>
          <MediaCarrierDisplayTitle
            title={displayTitle}
            frame={mediaCarrierFrame}
          />
        </div>
        {displayOriginalTitle ? (
          <div className={`mt-2 ${ratingLabelFontClassName} text-xs uppercase leading-5 text-stone-600`}>
            {displayOriginalTitle}
          </div>
        ) : null}

        <div className={`mt-3 min-w-0 ${MEDIA_IDENTITY_FONT_CLASS_NAME} text-xs leading-5 text-stone-800`}>
          {metaItems.map((metaItem, index) => (
            <Fragment key={`${metaItem}-${index}`}>
              {index > 0 ? <span className="mx-1.5">•</span> : null}
              {index === 1 && item.releaseYear ? (
                <Link className="break-words underline underline-offset-4 hover:text-stone-950" href={`/archive?year=${item.releaseYear}&yearMode=release`}>
                  {metaItem}
                </Link>
              ) : <span className="break-words">{metaItem}</span>}
            </Fragment>
          ))}
          {item.mediaType === "book" && item.writerCreators.length ? <>
            {metaItems.length ? <span className="mx-1.5">•</span> : null}
            <MediaItemWriterLinks creators={item.writerCreators} />
          </> : null}
          {item.mediaType === "series" ? (() => {
            const networks = item.entryCreators.filter(creator => creator.roleCode === "network");
            const fallback = getStringListFact(item.metadataFacts, "networks").join(", ");
            if (!networks.length && !fallback) return null;
            return <>
              {metaItems.length ? <span className="mx-1.5" aria-hidden="true">•</span> : null}
              <span title="Вещатели" className="break-words">
                <CreatorRoleIcon code="network" className="mr-1 inline-block size-3.5 align-text-bottom text-stone-500" />
                <span className="sr-only">Вещатели: </span>
                {networks.length ? <MediaItemCreatorLinks creators={networks} mediaType="series" /> : fallback}
              </span>
            </>;
          })() : null}
          {item.mediaType === "film" || item.mediaType === "anime" ? (() => {
            const directors = item.entryCreators.filter(creator => creator.roleCode === "director");
            const fallback = getStringListFact(item.metadataFacts, "directors").join(", ");
            if (!directors.length && !fallback) return null;
            return <>
              {metaItems.length ? <span className="mx-1.5" aria-hidden="true">•</span> : null}
              <span title="Режиссёры" className="break-words">
                <CreatorRoleIcon code="director" className="mr-1 inline-block size-3.5 align-text-bottom text-stone-500" />
                <span className="sr-only">Режиссёры: </span>
                {directors.length ? <MediaItemCreatorLinks creators={directors} mediaType={item.mediaType} /> : fallback}
              </span>
            </>;
          })() : null}
          {item.mediaType === "boardgame" ? <BoardgameDetailsFacts facts={{ authors: item.metadataFacts?.authors, bggCreators: item.metadataFacts?.bggCreators }} creators={item.entryCreators.filter(creator => creator.roleCode === "designer")} genres={[]} hasUnifiedGenres separatorBefore={metaItems.length > 0} /> : null}
          {item.mediaType === "game" ? (() => {
            const developers = item.entryCreators.filter(creator => creator.roleCode === "developer");
            const fallback = getStringListFact(item.metadataFacts, "developers").join(", ");
            if (!developers.length && !fallback) return null;
            return <>
              {metaItems.length ? <span className="mx-1.5" aria-hidden="true">•</span> : null}
              <span title="Разработчики" className="break-words">
                <CreatorRoleIcon code="developer" className="mr-1 inline-block size-3.5 align-text-bottom text-stone-500" />
                <span className="sr-only">Разработчики: </span>
                {developers.length ? <MediaItemCreatorLinks creators={developers} /> : fallback}
              </span>
            </>;
          })() : null}
        </div>

        <div className="mt-3 grid gap-2">
          <div className="flex gap-2">
            <Link
              href={`/media/${item.code}`}
              className={cn(
                buttonVariants({ variant: "outline", size: "icon" }),
                "h-14 min-w-0 flex-1 px-4 text-base hover:border-stone-700 hover:bg-stone-50 hover:text-stone-700 [&_svg]:size-6",
              )}
            >
              <FolderOpen />
              Открыть досье
            </Link>
            {(currentAuthor || isDemo) && item.currentAuthorScore === null ? (
              <AuthorMediaStatusControls
                className="mt-0"
                currentAuthorScore={item.currentAuthorScore}
                currentAuthorHasRating={item.currentAuthorRatedAt != null}
                isAuthorized={Boolean(currentAuthor)}
                currentAuthorStatus={item.currentAuthorStatus}
                mediaItemCode={item.code}
                variant="preview"
              />
            ) : null}
          </div>
          {activeQuiz && isQuizMediaTypeAllowed(activeQuiz.mediaTypes, item.mediaType) ? (
            <QuizGuessButton titleId={item.id} variant="preview" />
          ) : null}
        </div>

        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-dashed border-stone-300 pt-2">
          <ArchiveRatingPanel
            compact
            displayFontClassName={ratingDisplayFontClassName}
            label="Оценка архива"
            labelFontClassName={ratingLabelFontClassName}
            ratingPanelVariant={mediaCarrierFrame?.ratingPanelVariant}
            ratingsCount={item.ratingsCount}
            score={item.averageScore}
          />
          <MediaItemRatingDialog
            key={ratingOpenRequestKey ?? "rating-panel"}
            mediaItemCode={item.code}
            franchiseCode={firstFranchiseCode}
            title={displayTitle}
            currentAuthor={currentAuthor}
            currentAuthorFirstExperiencedAt={item.currentAuthorFirstExperiencedAt}
            currentAuthorFirstExperiencedPrecision={
              item.currentAuthorFirstExperiencedPrecision
            }
            currentAuthorScore={item.currentAuthorScore}
            releaseYear={item.releaseYear}
            panelDisplayClassName={ratingDisplayFontClassName}
            panelLabelClassName={ratingLabelFontClassName}
            panelVariant={mediaCarrierFrame?.ratingPanelVariant}
            openRequestKey={ratingOpenRequestKey}
            size="compact"
          />
        </div>
        <div className="mt-4 grid w-full grid-cols-1 items-start gap-3 border-t border-dashed border-stone-300 pt-3">
          {showSeriesSection ? (
            <section className="min-w-0 text-sm leading-6 text-stone-800 wrap-anywhere" aria-label="Серии">
              <div className="flex items-center gap-2">
                <h3 className={`text-xs font-semibold uppercase leading-6 text-stone-600 ${MEDIA_IDENTITY_FONT_CLASS_NAME}`}>
                  Серии
                </h3>
                {franchiseAction}
              </div>
              {item.franchises.length > 0 ? (
                <MediaItemFranchiseLinks
                  franchises={item.franchises}
                  containerClassName="mt-1 flex flex-wrap items-center gap-1.5"
                  className="rounded-full bg-[var(--archive-bg-end)] px-2.5 py-1 text-xs font-medium lowercase leading-5 text-stone-100 transition-colors hover:bg-[var(--archive-bg-start)] hover:text-white"
                />
              ) : null}
            </section>
          ) : null}
          <MediaItemTags key={item.code} tags={item.tags} mediaItemCode={item.code} canAssign={Boolean(currentAuthor)} />
        </div>

        {currentAdmin ? (
          <div className="mt-auto flex justify-end pt-4">
            <AdminEntityEditLink
              ariaLabel={`Редактировать запись ${displayTitle}`}
              href={`/admin/media/${item.id}/edit`}
              tooltipLabel="Редактировать запись"
              tooltipSide="left"
            />
          </div>
        ) : null}

      </div>
    </div>
  );
}
