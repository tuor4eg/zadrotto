import { ArchiveWantedAuthorContext } from "@/app/archive/archive-wanted-author-context";
import { WorksBasedOn } from "@/components/archive/entry-source-links";
import { getWorksBasedOn } from "@/db/queries/entry-sources";
import { canManageFranchises } from "@/lib/franchises/access";
import { getTagByCode, searchTags } from "@/db/queries/tags";
import { getMigratedSeriesTagCode } from "@/db/queries/classification-migration";
import { buildArchivePageMetadata, getPaginationRedirect } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import { getArchiveLinkMetadata } from "@/lib/archive/link-metadata-loader";
import { getActivePlatformBySlug, searchArchivePlatformMatches } from "@/db/queries/platforms";
import { ArchiveSelectedPlatform } from "./archive-platform-context";
import { notFound, redirect } from "next/navigation";
import { buildCreatorArchiveHref } from "@/lib/media/creator-role-filter";
import { getCreatorBySlug, getCreatorMediaTypeCodes, searchArchiveCreatorMatches } from "@/db/queries/creators";
import { ArchiveSelectedCreator } from "./archive-creator-context";
import { getActiveGenreBySlug, searchArchiveGenreMatches } from "@/db/queries/genres";
import { ArchiveSelectedTag } from "./archive-tag-context";
import { ArchiveSelectedGenre } from "./archive-genre-context";
import { connection } from "next/server";

import {
  creatorArchiveCondition,
  getCatalogMediaItems,
  getCatalogMediaTypeCounts,
  getCatalogReleaseYearBounds,
  getPublishedMediaTypeCounts,
} from "@/db/queries/media-items";
import {
  getFranchiseByCode,
  getFranchiseOptions,
  getPublishedFranchiseBranch,
  searchArchiveSeriesMatches,
} from "@/db/queries/franchises";
import { getMediaCarrierOptions } from "@/db/queries/media-carriers";
import { getEffectiveMediaTypeOptions } from "@/db/queries/media-types";
import { getArchiveSettings } from "@/db/queries/archive-settings";
import { isAiScenarioEnabled } from "@/db/queries/ai-scenarios";
import { ArchiveToasts, type ArchiveToast } from "@/components/ui/archive-toasts";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";
import { canAuthorCreateFranchise } from "@/lib/authors/media-publication";
import { AI_SCENARIO_KEYS } from "@/lib/ai/scenarios/catalog";
import { parsePage, parsePageSize } from "@/lib/common/pagination";
import { ArchiveAuthorMediaSuggestion } from "@/app/archive-author-media-suggestion";
import { CatalogHeaderControlsWithDemo } from "@/components/user-state/catalog-header-controls-with-demo";
import { PublicSiteHeader } from "@/components/archive/public-site-header";
import {
  parseAuthorRatingFilter,
  parseCatalogSort,
  parseCatalogSortDirection,
  parseCatalogYear,
  parseCatalogYearMode,
  parseMediaTypeFilter,
  isAuthorOnlyCatalogSort,
  isAuthorOnlyCatalogYearMode,
  parseArchiveRatingComparison,
  parseRatedByAuthorId,
  type ArchiveRatingComparison,
} from "@/app/media-items-catalog-logic";
import { MediaItemsCatalog } from "@/app/media-items-catalog";
import { createAuthorMediaItemAction } from "@/app/author/(protected)/media/actions";
import { getAuthorMediaFormErrorMessage } from "@/app/author/(protected)/media/messages";
import { sortMediaTypesByCount } from "@/lib/media/types";
import { getActiveQuiz, getActiveQuizParticipantState } from "@/db/queries/quizzes";
import {
  ArchiveSelectedSeries,
  ArchiveSeriesMatches,
} from "@/app/archive/archive-series-context";
import { ArchiveRatedAuthorContext } from "@/app/archive/archive-rated-author-context";
import { getPublicUserProfile } from "@/db/queries/friends";

const CATALOG_PAGE_SIZE_OPTIONS = [24, 48, 72, 96] as const;
const DEFAULT_CATALOG_PAGE_SIZE = 48;

type HomeProps = {
  searchParams: Promise<{
    mine?: string;
    page?: string;
    pageSize?: string;
    q?: string;
    ratedBy?: string;
    wantedBy?: string;
    compare?: string;
    series?: string;
    tag?: string;
    seriesChildren?: string;
    genre?: string;
    platform?: string;
    creator?: string;
    creatorRole?: string;
    creatorScope?: string;
    dir?: string;
    sort?: string;
    suggested?: string;
    suggestedItemCode?: string;
    suggestedItemId?: string;
    suggestionError?: string;
    type?: string;
    year?: string;
    yearMode?: string;
  }>;
};

export async function generateMetadata({ searchParams }: HomeProps): Promise<Metadata> {
  const params = await searchParams;
  return buildArchivePageMetadata(params, await getArchiveLinkMetadata(params));
}

export default async function Home({ searchParams }: HomeProps) {
  await connection();

  const [headerState, params, archiveSettings] = await Promise.all([
    getPublicSiteHeaderState(),
    searchParams,
    getArchiveSettings(),
  ]);
  const currentAuthor = headerState.author;
  const currentAdminUser = headerState.currentAdminUser;
  const mayManageFranchises = canManageFranchises(currentAuthor);
  const selectedTag = params.tag ? await getTagByCode(params.tag.trim()) : null;
  if (params.tag && !selectedTag) notFound();
  const requestedSeriesCode = params.series?.trim() ?? "";
  if (requestedSeriesCode) {
    const convertedTag = await getMigratedSeriesTagCode(requestedSeriesCode);
    if (convertedTag) {
      const next = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) if (typeof value === "string" && !["series", "seriesChildren", "page", "tag"].includes(key)) next.set(key, value);
      next.set("tag", convertedTag);
      redirect(`/archive?${next.toString()}`);
    }
  }
  const requestedRatedByAuthorId = parseRatedByAuthorId(params.ratedBy);
  const requestedWantedByAuthorId = parseRatedByAuthorId(params.wantedBy);
  if (params.wantedBy && (!requestedWantedByAuthorId || params.ratedBy)) notFound();
  const selectedCreator = params.creator ? await getCreatorBySlug(params.creator.trim()) : null;
  if (params.creator && !selectedCreator) notFound();
  const creatorScope = selectedCreator && params.creatorScope === "works" ? "works" : undefined;
  if (creatorScope && params.creatorRole) {
    const next = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])));
    next.delete("creatorRole");
    next.delete("page");
    redirect(`/archive?${next.toString()}`);
  }
  const selectedCreatorRole=selectedCreator?.roles.find(role=>role.code===params.creatorRole)?.code;
  if(selectedCreator&&params.creatorRole&&!selectedCreatorRole)notFound();
  const selectedPlatform = params.platform ? await getActivePlatformBySlug(params.platform.trim()) : null;
  const selectedGenre = params.genre ? await getActiveGenreBySlug(params.genre.trim()) : null;
  const [viewerMediaTypes, activeQuiz, selectedSeries, requestedRatedProfile, requestedWantedProfile] = await Promise.all([
    getEffectiveMediaTypeOptions(currentAuthor?.id),
    currentAuthor ? getActiveQuiz() : Promise.resolve(null),
    (!selectedGenre || selectedCreator) && requestedSeriesCode ? getFranchiseByCode(requestedSeriesCode) : Promise.resolve(null),
    requestedRatedByAuthorId
      ? getPublicUserProfile(
          requestedRatedByAuthorId,
          currentAuthor?.id,
          Boolean(currentAdminUser),
        )
      : Promise.resolve(null),
    requestedWantedByAuthorId
      ? getPublicUserProfile(requestedWantedByAuthorId, currentAuthor?.id, Boolean(currentAdminUser))
      : Promise.resolve(null),
  ]);
  if (requestedWantedByAuthorId && !requestedWantedProfile?.canViewJournal) notFound();
  const wantedProfile = requestedWantedProfile?.canViewJournal ? requestedWantedProfile : null;
  const wantedByAuthorId = wantedProfile?.id;
  const wantedMediaTypes = wantedProfile ? await getEffectiveMediaTypeOptions(wantedProfile.id) : null;
  const wantedEnabledCodes = wantedMediaTypes ? new Set(wantedMediaTypes.filter(row => row.isEnabled).map(row => row.code)) : null;
  const effectiveMediaTypes = wantedEnabledCodes ? viewerMediaTypes.filter(row => wantedEnabledCodes.has(row.code)) : viewerMediaTypes;
  const tagMatches = params.q && !selectedTag ? await searchTags(params.q) : [];
  const ratedProfile = requestedRatedProfile?.canViewJournal ? requestedRatedProfile : null;
  const ratedByAuthorId = ratedProfile?.id;
  const ratingComparison = parseArchiveRatingComparison(params.compare);
  const hasRatingSubject = Boolean(ratedByAuthorId || currentAuthor);
  const activeQuizParticipant = activeQuiz && currentAuthor
    ? await getActiveQuizParticipantState(currentAuthor.id)
    : null;
  const isActiveQuizParticipant = Boolean(
    activeQuiz && activeQuizParticipant?.quizId === activeQuiz.id,
  );
  const canGuessActiveQuiz = Boolean(
    isActiveQuizParticipant && activeQuizParticipant && !activeQuizParticipant.completed,
  );
  const accessibleMediaTypeCodes = effectiveMediaTypes.map(({ code }) => code);
  const creatorSourceMediaTypeCodes = creatorScope ? accessibleMediaTypeCodes : undefined;
  const creatorIncludedWorksMediaTypeCodes = selectedCreator && !creatorScope && !selectedCreatorRole
    ? accessibleMediaTypeCodes
    : undefined;
  const creatorMediaTypeCodes = selectedCreator
    ? await getCreatorMediaTypeCodes(selectedCreator.id, accessibleMediaTypeCodes, creatorArchiveCondition({
      creatorId: selectedCreator.id,
      creatorSourceMediaTypeCodes,
      creatorIncludedWorksMediaTypeCodes: creatorScope ? undefined : accessibleMediaTypeCodes,
    }))
    : null;
  const creatorWorksMediaTypeCodes = selectedCreator
    ? creatorScope ? creatorMediaTypeCodes : await getCreatorMediaTypeCodes(
      selectedCreator.id,
      accessibleMediaTypeCodes,
      creatorArchiveCondition({ creatorId: selectedCreator.id, creatorSourceMediaTypeCodes: accessibleMediaTypeCodes }),
    )
    : null;
  const mediaTypes = effectiveMediaTypes.filter(({ isEnabled, code }) =>
    creatorMediaTypeCodes ? creatorMediaTypeCodes.includes(code) : isEnabled);
  const enabledMediaTypeCodes = mediaTypes.map(({ code }) => code);
  const searchQuery = params.q?.trim() ?? "";
  const catalogSearchQuery = !selectedCreator && (selectedGenre || selectedSeries) ? "" : searchQuery;
  const mediaTypeFilter = parseMediaTypeFilter(params.type ?? null, mediaTypes);
  if (selectedCreator && params.type && mediaTypeFilter === "all") {
    const next = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])));
    next.delete("type");
    next.delete("page");
    redirect(`/archive?${next.toString()}`);
  }
  const pageSize = parsePageSize(
    params.pageSize,
    CATALOG_PAGE_SIZE_OPTIONS,
    DEFAULT_CATALOG_PAGE_SIZE,
  );
  const authorRatingFilter = currentAuthor && !wantedByAuthorId
    ? parseAuthorRatingFilter(params.mine ?? null)
    : "all";
  const urlAuthorRatingFilter = parseAuthorRatingFilter(params.mine ?? null);
  const displayedAuthorRatingFilter = currentAuthor ? authorRatingFilter : urlAuthorRatingFilter;
  const headerAuthorRatingFilter = displayedAuthorRatingFilter === "wanted" ? "all" : displayedAuthorRatingFilter;
  const wantedContextProfile = wantedProfile ?? (!ratedByAuthorId && authorRatingFilter === "wanted" ? currentAuthor : null);
  const parsedSort = selectedSeries && !selectedCreator && params.sort === undefined
    ? "release_year"
    : parseCatalogSort(params.sort ?? null);
  const sort = (
    !hasRatingSubject && isAuthorOnlyCatalogSort(parsedSort)
  ) || (
    ratedByAuthorId && parsedSort === "my_first_experience_year"
  ) ? "title" : parsedSort;
  const sortDirection = parseCatalogSortDirection(params.dir ?? null, sort);
  const yearFilter = parseCatalogYear(params.year ?? null);
  const parsedYearMode = parseCatalogYearMode(params.yearMode ?? null);
  const yearMode = (
    !hasRatingSubject && isAuthorOnlyCatalogYearMode(parsedYearMode)
  ) || (
    ratedByAuthorId && parsedYearMode === "experience"
  ) ? "release" : parsedYearMode;
  const [
    catalog,
    mediaTypeCounts,
    releaseYearBounds,
    authorMediaSuggestionData,
    seriesMatches,
    selectedSeriesBranch,
    seriesAdaptations,
    genreMatches,
    creatorMatches,
    platformMatches,
  ] =
    await Promise.all([
      getCatalogMediaItems({
        authorRatingFilter,
        currentAuthorId: currentAuthor?.id,
        ratedByAuthorId,
        wantedByAuthorId,
        enabledMediaTypeCodes,
        mediaTypeFilter,
        page: parsePage(params.page),
        pageSize,
        searchQuery: catalogSearchQuery,
        seriesId: selectedSeries?.id,
        tagId: selectedTag?.id,
        includeSeriesDescendants: params.seriesChildren !== "0",
        genreId: selectedGenre?.id,
        platformId: selectedPlatform?.id,
        creatorId: selectedCreator?.id,
        creatorRole: selectedCreatorRole,
        creatorSourceMediaTypeCodes,
        creatorIncludedWorksMediaTypeCodes,
        sort,
        sortDirection,
        yearFilter,
        yearMode,
      }),
      getCatalogMediaTypeCounts({
        authorRatingFilter,
        currentAuthorId: currentAuthor?.id,
        ratedByAuthorId,
        wantedByAuthorId,
        enabledMediaTypeCodes,
        searchQuery: catalogSearchQuery,
        seriesId: selectedSeries?.id,
        tagId: selectedTag?.id,
        includeSeriesDescendants: params.seriesChildren !== "0",
        genreId: selectedGenre?.id,
        platformId: selectedPlatform?.id,
        creatorId: selectedCreator?.id,
        creatorRole: selectedCreatorRole,
        creatorSourceMediaTypeCodes,
        creatorIncludedWorksMediaTypeCodes,
        yearFilter,
        yearMode,
      }),
      getCatalogReleaseYearBounds(enabledMediaTypeCodes, selectedGenre?.id, selectedCreator?.id, selectedPlatform?.id, selectedCreatorRole, creatorSourceMediaTypeCodes, creatorIncludedWorksMediaTypeCodes),
      currentAuthor
          ? Promise.all([
            getFranchiseOptions(currentAuthor.id),
            getMediaCarrierOptions(),
            isAiScenarioEnabled(AI_SCENARIO_KEYS.SUGGEST_SERIES),
            getPublishedMediaTypeCounts(),
          ]).then(
            ([franchises, mediaCarriers, canSuggestFranchises, mediaTypeCounts]) => ({
              canCreateFranchise: mayManageFranchises && canAuthorCreateFranchise({
                canPublishFranchisesWithoutReview:
                  true,
              }),
              canPublishFranchisesWithoutReview:
                true,
              canPublishMediaWithoutReview: currentAuthor.canPublishMediaWithoutReview,
              canSuggestFranchises: mayManageFranchises && canSuggestFranchises,
              franchises,
              publishedFranchises: franchises.filter(
                (franchise) => franchise.publicationStatus === "published",
              ),
              mediaCarriers,
              mediaTypeCounts,
            }),
          )
        : Promise.resolve(null),
      searchQuery && !selectedSeries && !selectedGenre
        ? searchArchiveSeriesMatches(searchQuery, enabledMediaTypeCodes)
        : Promise.resolve({ items: [], totalCount: 0 }),
      selectedSeries
        ? getPublishedFranchiseBranch(selectedSeries.id, enabledMediaTypeCodes)
        : Promise.resolve(null),
      selectedSeries
        ? getWorksBasedOn("series", selectedSeries.id, accessibleMediaTypeCodes)
        : Promise.resolve([]),
      searchQuery && !selectedSeries && !selectedGenre
        ? searchArchiveGenreMatches(searchQuery, enabledMediaTypeCodes)
        : Promise.resolve({ items: [], totalCount: 0 }),
      searchQuery && !selectedSeries && !selectedGenre && !selectedCreator
        ? searchArchiveCreatorMatches(searchQuery, enabledMediaTypeCodes)
        : Promise.resolve({ items: [], totalCount: 0 }),
      searchQuery && !selectedPlatform
        ? searchArchivePlatformMatches(searchQuery, enabledMediaTypeCodes)
        : Promise.resolve({ items: [], totalCount: 0 }),
    ]);
  const paginationRedirect = getPaginationRedirect("/archive", params, catalog.page);
  if (paginationRedirect) redirect(paginationRedirect);
  const preservedCatalogParams = new URLSearchParams();
  for (const key of ["tag", "mine", "pageSize", "dir", "sort", "type", "year", "yearMode", "ratedBy", "wantedBy", "compare", "creator", "creatorRole", "creatorScope", "platform"] as const) {
    const value = params[key];
    if (value) preservedCatalogParams.set(key, value);
  }
  const creatorRoleParams=new URLSearchParams();
  for(const key of ["tag", "mine","pageSize","q","series","seriesChildren","genre","platform","dir","sort","type","year","yearMode","ratedBy","wantedBy","compare"] as const) {
    const value=params[key];if(value)creatorRoleParams.set(key,value);
  }
  const creatorRoleHrefs=selectedCreator?Object.fromEntries(selectedCreator.roles.map(role=>[role.code,buildCreatorArchiveHref({
    creatorSlug:selectedCreator.slug,roleCode:role.code,searchParams:creatorRoleParams.toString(),
  })])):{};
  const creatorAllRolesHref=selectedCreator?buildCreatorArchiveHref({creatorSlug:selectedCreator.slug,searchParams:creatorRoleParams.toString()}):undefined;
  const creatorWorksHref = selectedCreator && creatorWorksMediaTypeCodes?.length ? buildCreatorArchiveHref({
    creatorSlug: selectedCreator.slug, scope: "works", searchParams: creatorRoleParams.toString(),
  }) : undefined;
  const getArchiveSeriesHref = (seriesCode?: string) => {
    const nextParams = new URLSearchParams(preservedCatalogParams);
    if (seriesCode) nextParams.delete("tag");
    if (selectedCreator) {
      if (params.q) nextParams.set("q", params.q);
      if (selectedGenre) nextParams.set("genre", selectedGenre.slug);
    }
    if (seriesCode) nextParams.set("series", seriesCode);
    if (seriesCode && seriesCode === selectedSeries?.code && params.seriesChildren === "0") {
      nextParams.set("seriesChildren", "0");
    }
    const queryString = nextParams.toString();
    return queryString ? `/archive?${queryString}` : "/archive";
  };
  const seriesSelectionHrefs = Object.fromEntries(
    seriesMatches.items.flatMap((series) => [
      [series.id, getArchiveSeriesHref(series.code)] as const,
      ...series.parents.map((parent) => [
        parent.id,
        getArchiveSeriesHref(parent.code),
      ] as const),
    ]),
  );
  const getRatedContextHref = (comparison: ArchiveRatingComparison | null) => {
    const nextParams = new URLSearchParams();
    for (const key of ["tag", "mine", "pageSize", "q", "series", "seriesChildren", "genre", "platform", "creator", "creatorRole", "creatorScope", "dir", "sort", "type", "year", "yearMode"] as const) {
      if (!selectedCreator && selectedGenre && (key === "q" || key === "series" || key === "seriesChildren")) continue;
      const value = params[key];
      if (value) nextParams.set(key, value);
    }
    if (ratedByAuthorId && comparison) {
      nextParams.set("ratedBy", String(ratedByAuthorId));
      if (comparison !== "mine") nextParams.set("compare", comparison);
    }
    const queryString = nextParams.toString();
    return queryString ? `/archive?${queryString}` : "/archive";
  };
  const suggestionErrorMessage = getAuthorMediaFormErrorMessage(params.suggestionError);
  const mediaTypesByCount = authorMediaSuggestionData
    ? sortMediaTypesByCount(mediaTypes, authorMediaSuggestionData.mediaTypeCounts)
    : mediaTypes;
  const suggestedItemId = Number(params.suggestedItemId);
  const suggestedItemHref =
    Number.isInteger(suggestedItemId) && suggestedItemId > 0
      ? params.suggested === "published" && params.suggestedItemCode
        ? `/media/${encodeURIComponent(params.suggestedItemCode)}`
        : params.suggested === "created"
          ? `/author/media/${suggestedItemId}/edit`
          : params.suggested === "submitted" && params.suggestedItemCode
            ? `/author/media?q=${encodeURIComponent(params.suggestedItemCode)}`
            : null
      : null;
  const suggestionSuccessMessage =
    params.suggested === "created"
      ? "создана в черновиках."
      : params.suggested === "submitted"
        ? "создана и отправлена на проверку."
        : params.suggested === "published"
          ? "создана и опубликована."
          : null;
  const toastMessages = [
    ...(suggestionSuccessMessage
      ? [
          {
            id: "suggested",
            ...(suggestedItemHref
              ? { link: { href: suggestedItemHref, label: "Запись" } }
              : {}),
            tone: "success",
            text: suggestionSuccessMessage,
          } satisfies ArchiveToast,
        ]
      : []),
    ...(suggestionErrorMessage
      ? [
          {
            id: params.suggestionError ?? "suggestion-error",
            tone: "error",
            text: suggestionErrorMessage,
          } satisfies ArchiveToast,
        ]
      : []),
  ];

  return (
    <main className="archive-page archive-catalog-page text-stone-950">
      <ArchiveToasts
        clearParams={[
          "suggested",
          "suggestedItemCode",
          "suggestedItemId",
          "suggestionError",
        ]}
        messages={toastMessages}
      />
      <div className="mx-auto flex min-h-0 w-full max-w-[1480px] flex-1 flex-col gap-3">
        <PublicSiteHeader
        {...headerState.headerProps}
        showMediaSuggestion={Boolean(currentAuthor && authorMediaSuggestionData)}
        controls={
          <CatalogHeaderControlsWithDemo
            key={selectedSeries?.code ?? "archive-search"}
            authorRatingFilter={headerAuthorRatingFilter}
            currentAuthor={Boolean(currentAuthor)}
            mediaTypeFilter={mediaTypeFilter}
            minReleaseYear={releaseYearBounds.minReleaseYear}
            ratedByAuthor={Boolean(ratedByAuthorId)}
            searchQuery={!selectedCreator && selectedGenre ? "" : searchQuery}
            sort={sort}
            sortDirection={sortDirection}
            yearFilter={yearFilter}
            yearMode={yearMode}
          />
        }
        />
        <div className="archive-catalog-shell flex min-h-0 w-full flex-1 flex-col gap-3">
          {selectedPlatform ? <ArchiveSelectedPlatform adminCanEdit={Boolean(currentAdminUser)} platform={selectedPlatform} clearHref={(() => {
            const next = new URLSearchParams();
            for (const [key, value] of Object.entries(params)) {
              if (value && key !== "platform" && key !== "page") next.set(key, value);
            }
            return next.size ? `/archive?${next.toString()}` : "/archive";
          })()} /> : null}
          {selectedCreator ? <ArchiveSelectedCreator adminCanEdit={Boolean(currentAdminUser)} creator={selectedCreator} roleHrefs={creatorRoleHrefs} allRolesHref={creatorAllRolesHref} selectedRole={selectedCreatorRole}
            worksHref={creatorWorksHref} showWorks={creatorScope === "works"}
            clearHref={(() => {
            const next = new URLSearchParams();
            for (const key of ["tag", "mine", "pageSize", "q", "series", "seriesChildren", "genre", "platform", "dir", "sort", "type", "year", "yearMode", "ratedBy", "wantedBy", "compare"] as const) {
              const value = params[key];
              if (value) next.set(key, value);
            }
            return next.size ? `/archive?${next.toString()}` : "/archive";
          })()} /> : null}
          {selectedGenre ? <ArchiveSelectedGenre adminCanEdit={Boolean(currentAdminUser)} genre={selectedGenre} clearHref={(() => {
            const next = new URLSearchParams(getArchiveSeriesHref(selectedSeries?.code).split("?")[1] ?? "");
            next.delete("genre");
            return next.size ? `/archive?${next.toString()}` : "/archive";
          })()} /> : null}
          {selectedTag ? <ArchiveSelectedTag tag={selectedTag} clearHref={(() => {
            const next = new URLSearchParams();
            for (const [key, value] of Object.entries(params)) {
              if (typeof value === "string" && key !== "tag" && key !== "page") next.set(key, value);
            }
            return next.size ? `/archive?${next.toString()}` : "/archive";
          })()} /> : null}
          {selectedSeries ? (
            <>
              <ArchiveSelectedSeries
                adminCanEdit={Boolean(currentAdminUser)}
                authorCanEdit={mayManageFranchises}
                authorCanAddMedia={mayManageFranchises}
                clearHref={getArchiveSeriesHref()}
                includeDescendants={params.seriesChildren !== "0"}
                toggleDescendantsHref={(() => {
                  const next = new URLSearchParams();
                  for (const [key, value] of Object.entries(params)) {
                    if (value && key !== "page") next.set(key, value);
                  }
                  if (params.seriesChildren === "0") next.delete("seriesChildren");
                  else next.set("seriesChildren", "0");
                  return `/archive?${next.toString()}`;
                })()}
                item={{
                  id: selectedSeries.id,
                  code: selectedSeries.code,
                  title: selectedSeries.title,
                  mediaItemsCount: catalog.totalCount,
                  parents: selectedSeries.parents,
                }}
                parentHrefs={Object.fromEntries(
                  selectedSeries.parents.map((parent) => [
                    parent.id,
                    getArchiveSeriesHref(parent.code),
                  ]),
                )}
                mediaTypes={mediaTypes}
                childSeries={(selectedSeriesBranch?.children ?? []).map((child) => ({
                  id: child.id,
                  href: getArchiveSeriesHref(child.code),
                  title: child.title,
                }))}
              />
              <WorksBasedOn works={seriesAdaptations} />
            </>
          ) : (
            <ArchiveSeriesMatches
              tags={tagMatches}
              tagMoreHref={`/tags?q=${encodeURIComponent(searchQuery)}`}
              tagSelectionHrefs={Object.fromEntries(tagMatches.map(tag => {
                const next = new URLSearchParams(preservedCatalogParams);
                next.set("tag", tag.code);
                return [tag.id, `/archive?${next.toString()}`];
              }))}
              items={seriesMatches.items}
              moreHref={`/series?q=${encodeURIComponent(searchQuery)}`}
              selectionHrefs={seriesSelectionHrefs}
              totalCount={seriesMatches.totalCount}
              platforms={platformMatches.items}
              platformTotalCount={platformMatches.totalCount}
              platformMoreHref={`/platforms?q=${encodeURIComponent(searchQuery)}`}
              platformSelectionHrefs={Object.fromEntries(platformMatches.items.map((platform) => {
                const next = new URLSearchParams(preservedCatalogParams);
                if (selectedGenre) next.set("genre", selectedGenre.slug);
                next.set("platform", platform.slug);
                return [platform.id, `/archive?${next.toString()}`];
              }))}
              genres={genreMatches.items}
              genreTotalCount={genreMatches.totalCount}
              genreMoreHref={`/genres?q=${encodeURIComponent(searchQuery)}`}
              creators={creatorMatches.items}
              creatorTotalCount={creatorMatches.totalCount}
              creatorMoreHref={`/creators?q=${encodeURIComponent(searchQuery)}`}
              creatorSelectionHrefs={Object.fromEntries(creatorMatches.items.map((creator) => {
                const nextParams = new URLSearchParams(preservedCatalogParams);
                nextParams.delete("tag");
                nextParams.set("creator", creator.slug);
                return [creator.id, `/archive?${nextParams.toString()}`];
              }))}
              genreSelectionHrefs={Object.fromEntries(genreMatches.items.map((genre) => {
                const nextParams = new URLSearchParams(preservedCatalogParams);
                nextParams.set("genre", genre.slug);
                return [genre.id, `/archive?${nextParams.toString()}`];
              }))}
            />
          )}
          {wantedContextProfile ? <ArchiveWantedAuthorContext profile={wantedContextProfile} isSelf={wantedContextProfile.id === currentAuthor?.id} clearHref={(() => {
            const next = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
            next.delete("wantedBy"); next.delete("page");
            if (params.mine === "wanted") next.delete("mine");
            const query = next.toString();
            return query ? `/archive?${query}` : "/archive";
          })()} /> : null}
          {ratedProfile ? (
            <ArchiveRatedAuthorContext
              averageHref={getRatedContextHref("average")}
              clearHref={getRatedContextHref(null)}
              comparison={ratingComparison}
              mineHref={getRatedContextHref("mine")}
              profile={ratedProfile}
            />
          ) : null}


          <MediaItemsCatalog
          activeQuiz={activeQuiz && canGuessActiveQuiz ? { id: activeQuiz.id, mediaTypes: activeQuiz.mediaTypes } : null}
          authorRatingFilter={currentAuthor ? authorRatingFilter : urlAuthorRatingFilter}
          currentAdmin={Boolean(currentAdminUser)}
          defaultPageSize={DEFAULT_CATALOG_PAGE_SIZE}
          currentAuthor={
            currentAuthor ? { name: currentAuthor.name, code: currentAuthor.code } : null
          }
          canPublishFranchisesWithoutReview={
            authorMediaSuggestionData?.canPublishFranchisesWithoutReview ?? false
          }
          canManageFranchises={mayManageFranchises}
          canSuggestFranchises={authorMediaSuggestionData?.canSuggestFranchises ?? false}
          items={catalog.items}
          mediaTypeCounts={mediaTypeCounts}
          mediaTypeFilter={mediaTypeFilter}
          mediaTypes={mediaTypes}
          page={catalog.page}
          pageSizeOptions={CATALOG_PAGE_SIZE_OPTIONS}
          pageSize={catalog.pageSize}
          publishedFranchises={authorMediaSuggestionData?.publishedFranchises ?? []}
          ratedAuthorComparison={ratingComparison}
          ratedByAuthorId={ratedByAuthorId ?? null}
          wantedByAuthorId={wantedByAuthorId ?? null}
          searchQuery={!selectedCreator && selectedGenre ? "" : searchQuery}
          seriesCode={selectedSeries?.code ?? null}
          genreSlug={selectedGenre?.slug ?? null}
          platformSlug={selectedPlatform?.slug ?? null}
          creatorSlug={selectedCreator?.slug ?? null}
          creatorRole={selectedCreatorRole ?? null}
          creatorScope={creatorScope}
          sort={sort}
          sortDirection={sortDirection}
          totalCount={catalog.totalCount}
          totalPages={catalog.totalPages}
          yearFilter={yearFilter}
          yearMode={yearMode}
          />
        </div>
      </div>
      {currentAuthor && authorMediaSuggestionData ? (
        <ArchiveAuthorMediaSuggestion
          maxTitleAliases={archiveSettings.maxTitleAliases}
          action={createAuthorMediaItemAction}
          canManageFranchises={mayManageFranchises}
          canCreateFranchise={authorMediaSuggestionData.canCreateFranchise}
          canPublishMediaWithoutReview={authorMediaSuggestionData.canPublishMediaWithoutReview}
          canSuggestFranchises={authorMediaSuggestionData.canSuggestFranchises}
          defaultFranchiseIds={mayManageFranchises && selectedSeries ? [selectedSeries.id] : []}
          franchises={mayManageFranchises ? authorMediaSuggestionData.franchises : []}
          mediaCarriers={authorMediaSuggestionData.mediaCarriers}
          mediaTypeFilter={mediaTypeFilter}
          mediaTypes={mediaTypesByCount}
          searchQuery={!selectedCreator && selectedGenre ? "" : searchQuery}
        />
      ) : null}
    </main>
  );
}
