"use client";

import { hasDemoRating } from "@/lib/user-state/demo-profile";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState, useTransition } from "react";

import { MediaCatalogPreview } from "@/app/media-catalog-preview";
import { ARCHIVE_AUTHOR_MEDIA_SUGGEST_EVENT } from "@/lib/media/suggestion-events";
import {
  type AuthorRatingFilter,
  type CatalogSort,
  type CatalogSortDirection,
  type CatalogYearFilter,
  type CatalogYearMode,
  type MediaTypeFilter,
  DEFAULT_CATALOG_SORT,
  DEFAULT_CATALOG_SORT_DIRECTIONS,
} from "@/app/media-items-catalog-logic";
import { MediaTypeTabs } from "@/app/media-type-tabs";
import { MediaItemTile } from "@/app/media-item-tile";
import { MediaItemStatusTile } from "@/app/media-item-status-tile";
import { ArchiveCatalogLayout } from "@/components/archive/archive-catalog-layout";
import { PaginationNav } from "@/components/pagination-nav";
import { startRouteTransitionProgress } from "@/components/ui/route-transition-progress";
import type { CatalogMediaItem } from "@/db/queries/media-items";
import type { SearchableFranchiseOption } from "@/components/ui/searchable-franchise-select";
import type { ActiveQuizContext } from "@/lib/quizzes/model";
import { ARCHIVE_ONBOARDING_RECORD_FOCUSED_EVENT } from "@/lib/onboarding/model";
import { matchDemoAuthorRatingFilter } from "@/lib/user-state/demo-selectors";
import { useDemoProfile } from "@/lib/user-state/use-demo-profile";
import {
  sortMediaTypesByCount,
  type MediaType,
  type MediaTypeOption,
} from "@/lib/media/types";

type MediaItemsCatalogProps = {
  authorRatingFilter: AuthorRatingFilter;
  canPublishFranchisesWithoutReview: boolean;
  canSuggestFranchises: boolean;
  canManageFranchises?: boolean;
  currentAdmin: boolean;
  defaultPageSize: number;
  items: CatalogMediaItem[];
  mediaTypeCounts: Array<{
    count: number;
    mediaType: MediaType;
  }>;
  mediaTypeFilter: MediaTypeFilter;
  mediaTypes: MediaTypeOption[];
  page: number;
  pageSize: number;
  pageSizeOptions: readonly number[];
  publishedFranchises: SearchableFranchiseOption[];
  ratedAuthorComparison: "average" | "mine";
  ratedByAuthorId: number | null;
  wantedByAuthorId?: number | null;
  searchQuery: string;
  seriesCode: string | null;
  genreSlug?: string | null;
  platformSlug?: string | null;
  creatorSlug?: string | null;
  creatorRole?: string | null;
  creatorScope?: "works";
  sort: CatalogSort;
  sortDirection: CatalogSortDirection;
  totalCount: number;
  totalPages: number;
  yearFilter: CatalogYearFilter;
  yearMode: CatalogYearMode;
  currentAuthor: {
    name: string;
    code: string;
  } | null;
  activeQuiz: ActiveQuizContext | null;
};

function updateFilterParam(
  searchParams: URLSearchParams,
  key: string,
  value: string,
  emptyValue: string,
) {
  if (value === emptyValue || value.trim() === "") {
    searchParams.delete(key);
    return;
  }

  searchParams.set(key, value);
}

export function MediaItemsCatalog({
  activeQuiz,
  authorRatingFilter,
  canPublishFranchisesWithoutReview,
  canSuggestFranchises,
  canManageFranchises = false,
  currentAdmin,
  currentAuthor,
  defaultPageSize,
  items,
  mediaTypeCounts: mediaTypeCountRows,
  mediaTypeFilter,
  mediaTypes,
  page,
  pageSize,
  pageSizeOptions,
  publishedFranchises,
  ratedAuthorComparison,
  ratedByAuthorId,
  wantedByAuthorId = null,
  searchQuery,
  seriesCode,
  genreSlug = null,
  platformSlug = null,
  creatorSlug = null,
  creatorRole = null,
  creatorScope,
  sort,
  sortDirection,
  totalCount,
  totalPages,
  yearFilter,
  yearMode,
}: MediaItemsCatalogProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const demoProfile = useDemoProfile();
  const isDemo = Boolean(!currentAuthor && demoProfile && demoProfile.import.importedAt == null);
  const visibleItems = useMemo(() => {
    if (ratedByAuthorId || wantedByAuthorId || !isDemo || !demoProfile || authorRatingFilter === "all") return items;
    return items.filter((item) =>
      matchDemoAuthorRatingFilter(item.code, authorRatingFilter, demoProfile),
    );
  }, [authorRatingFilter, demoProfile, isDemo, items, ratedByAuthorId, wantedByAuthorId]);
  const [selectedId, setSelectedId] = useState(visibleItems[0]?.id);
  const [ratingOpenRequest, setRatingOpenRequest] = useState<{ itemId: number; key: number } | null>(null);
  const [, startTransition] = useTransition();
  const availableMediaTypes = useMemo(
    () =>
      sortMediaTypesByCount(mediaTypes, mediaTypeCountRows)
        .filter(
          (mediaType) =>
            mediaType.code === mediaTypeFilter ||
            mediaTypeCountRows.some((item) => item.mediaType === mediaType.code && item.count > 0),
        )
        .map((mediaType) => mediaType.code),
    [mediaTypeCountRows, mediaTypeFilter, mediaTypes],
  );
  const selectedItem = useMemo(
    () => visibleItems.find((item) => item.id === selectedId) ?? visibleItems[0] ?? null,
    [visibleItems, selectedId],
  );
  const archiveTotalCount = useMemo(
    () => mediaTypeCountRows.reduce((total, item) => total + item.count, 0),
    [mediaTypeCountRows],
  );
  const hasActiveFilters =
    Boolean(searchParams.get("tag")) ||
    Boolean(wantedByAuthorId) ||
    authorRatingFilter !== "all" ||
    mediaTypeFilter !== "all" ||
    searchQuery !== "" ||
    seriesCode !== null ||
    genreSlug !== null ||
    platformSlug !== null ||
    creatorSlug !== null ||
    yearFilter !== null;
  const paginationSearchParams = {
    tag: searchParams.get("tag") ?? undefined,
    mine: (currentAuthor || isDemo) && authorRatingFilter !== "all" ? authorRatingFilter : undefined,
    ratedBy: ratedByAuthorId ? String(ratedByAuthorId) : undefined,
    wantedBy: wantedByAuthorId ? String(wantedByAuthorId) : undefined,
    compare: ratedByAuthorId && ratedAuthorComparison !== "mine" ? ratedAuthorComparison : undefined,
    pageSize: pageSize !== defaultPageSize ? String(pageSize) : undefined,
    q: searchQuery || undefined,
    series: seriesCode ?? undefined,
    seriesChildren: seriesCode && searchParams.get("seriesChildren") === "0" ? "0" : undefined,
    genre: genreSlug ?? undefined,
    platform: platformSlug ?? undefined,
    creator: creatorSlug ?? undefined,
    creatorRole: creatorSlug ? creatorRole ?? undefined : undefined,
    creatorScope: creatorSlug ? creatorScope : undefined,
    dir:
      sortDirection !== DEFAULT_CATALOG_SORT_DIRECTIONS[sort]
        ? sortDirection
        : undefined,
    sort: sort !== DEFAULT_CATALOG_SORT ? sort : undefined,
    type: mediaTypeFilter !== "all" ? mediaTypeFilter : undefined,
    year: yearFilter !== null ? String(yearFilter) : undefined,
    yearMode: yearFilter !== null && yearMode !== "release" ? yearMode : undefined,
  };

  const replaceFilters = useCallback(
    (nextFilters: { type?: MediaTypeFilter }) => {
      const nextSearchParams = new URLSearchParams(searchParams.toString());

      nextSearchParams.delete("page");

      if (nextFilters.type !== undefined) {
        updateFilterParam(nextSearchParams, "type", nextFilters.type, "all");
      }

      const queryString = nextSearchParams.toString();

      if (queryString === searchParams.toString()) {
        return;
      }

      startRouteTransitionProgress();
      startTransition(() => {
        router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
      });
    },
    [pathname, router, searchParams],
  );

  function handleMediaTypeFilterChange(nextMediaTypeFilter: MediaTypeFilter) {
    replaceFilters({ type: nextMediaTypeFilter });
  }

  if (archiveTotalCount === 0 && !hasActiveFilters) {
    return (
      <div data-seasonal-surface="catalog-empty" className="archive-textured-block p-6 text-sm text-stone-600">
        Пока в архиве нет записей.
      </div>
    );
  }

  return (
    <ArchiveCatalogLayout
      toolbar={
        archiveTotalCount > 0 ? (
          <MediaTypeTabs
            availableMediaTypes={availableMediaTypes}
            mediaTypeCounts={mediaTypeCountRows}
            mediaTypes={mediaTypes}
            selectedMediaType={mediaTypeFilter}
            onChange={handleMediaTypeFilterChange}
          />
        ) : null
      }
      footer={
        <PaginationNav
          basePath={pathname}
          page={page}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          searchParams={paginationSearchParams}
          showPageJump
          totalCount={totalCount}
          totalPages={totalPages}
          variant="archive"
        />
      }
      preview={
        <MediaCatalogPreview
          canManageFranchises={canManageFranchises}
          canPublishFranchisesWithoutReview={canPublishFranchisesWithoutReview}
          canSuggestFranchises={canSuggestFranchises}
          currentAdmin={currentAdmin}
          currentAuthor={currentAuthor}
          franchises={publishedFranchises}
          item={selectedItem
            ? {
              ...selectedItem,
              currentAuthorScore: currentAuthor
                ? selectedItem.currentAuthorScore
                : (isDemo && demoProfile?.ratings[selectedItem.code]?.score) || null,
              currentAuthorStatus: currentAuthor
                ? selectedItem.currentAuthorStatus
                : (isDemo && demoProfile && !demoProfile.ratings[selectedItem.code]
                  ? (demoProfile.statuses[selectedItem.code]?.status ?? null)
                  : null),
            }
            : null}
          mediaTypes={mediaTypes}
          ratingOpenRequestKey={
            ratingOpenRequest && selectedItem && ratingOpenRequest.itemId === selectedItem.id
              ? ratingOpenRequest.key
              : null
          }
          activeQuiz={activeQuiz}
        />
      }
      previewKey={selectedItem?.id ?? null}
    >
      {visibleItems.length === 0 ? (
        <div className="col-span-full mt-3 rounded-md border border-stone-300/80 bg-stone-50/60 p-5 text-sm text-stone-600">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {mediaTypeFilter === "all"
                ? "Ничего не найдено"
                : "Записи выбранного типа не найдены."}
            </span>
            {currentAuthor ? (
              <button
                type="button"
                className="inline-flex h-9 items-center justify-center rounded-md border border-stone-300/80 bg-white px-3 font-mono text-xs font-semibold uppercase tracking-[0.12em] text-stone-700 transition-colors hover:border-stone-950 hover:text-stone-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent(ARCHIVE_AUTHOR_MEDIA_SUGGEST_EVENT, {
                      detail: { mediaType: mediaTypeFilter },
                    }),
                  );
                }}
              >
                Добавить в архив
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {visibleItems.map((item) => {
        const demoRating = isDemo && demoProfile ? demoProfile.ratings[item.code] : null;
        const demoStatus = isDemo && demoProfile ? demoProfile.statuses[item.code] : null;
        const tileProps = {
          href: `/media/${item.code}`,
          item,
          profileRating: ratedByAuthorId && item.ratedByAuthorScore !== null
            ? {
                comparison: ratedAuthorComparison,
                score: item.ratedByAuthorScore,
                viewerScore: item.currentAuthorScore,
              }
            : undefined,
          onSelect: () => {
            setSelectedId(item.id);
            window.dispatchEvent(new Event(ARCHIVE_ONBOARDING_RECORD_FOCUSED_EVENT));
          },
          onRatingClick: () => {
            setSelectedId(item.id);
            setRatingOpenRequest((current) => ({ itemId: item.id, key: (current?.key ?? 0) + 1 }));
            window.dispatchEvent(new Event(ARCHIVE_ONBOARDING_RECORD_FOCUSED_EVENT));
          },
          selected: selectedItem?.id === item.id,
        };

        return currentAuthor || isDemo ? (
          <MediaItemStatusTile
            key={item.id}
            {...tileProps}
            currentAuthorScore={currentAuthor ? item.currentAuthorScore : (demoRating?.score ?? null)}
            currentAuthorHasRating={currentAuthor ? item.currentAuthorRatedAt != null : Boolean(demoProfile && hasDemoRating(demoProfile, item.code))}
            isAuthorized={Boolean(currentAuthor)}
            currentAuthorStatus={currentAuthor
              ? item.currentAuthorStatus
              : (demoRating ? null : (demoStatus?.status ?? null))}
          />
        ) : (
          <MediaItemTile key={item.id} {...tileProps} />
        );
      })}
    </ArchiveCatalogLayout>
  );
}
