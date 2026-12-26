import { unionAll } from "drizzle-orm/pg-core";
import { persistedCoverImageType } from "@/lib/covers/image-type";
import { creatorWorksCondition, entryHasRelationshipsSql } from "@/db/queries/entry-sources";
import { getVisibleMediaItemTagsForItems } from "@/db/queries/tags";
import { authorCanManageFranchisesForExecutor, requireFranchiseManagerForExecutor } from "@/db/queries/franchise-access";
import { catalogTagMediaItemIdsSql, publicTagMediaItemIdsSql } from "@/db/queries/tag-membership";
import { lockClassificationMutations } from "@/db/queries/classification-lock";
import { deleteEntitySnapshotLinks } from "@/db/queries/provider-snapshots";
import { mediaMetadataFactsSql } from "@/db/queries/book-metadata";
import { mediaItemPlatformsJsonSql, publicMediaItemPlatformsJsonSql } from "@/db/queries/media-item-platforms";
import { entryWriterCreatorsJsonSql, entryCreatorsJsonSql, creatorCondition, type EntryWriterCreatorLink } from "@/db/queries/creators";
import { mediaItemHasEditorialReferenceSql } from "@/db/queries/editorial-document-references";
import { publishedSeriesMediaItemIdsSql, publishedSeriesMembershipSql } from "@/db/queries/series-membership";
import { hasUnifiedGenresSql, missingGenreSeriesBindingSql, publicMediaItemGenresJsonSql, visibleGenreSql, mediaItemGenresJsonSql } from "@/db/queries/media-item-genres";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import type {
  AuthorRatingFilter,
  CatalogSort,
  CatalogSortDirection,
  CatalogYearFilter,
  CatalogYearMode,
  MediaTypeFilter,
} from "@/app/media-items-catalog-logic";
import { DEFAULT_CATALOG_SORT_DIRECTIONS } from "@/app/media-items-catalog-logic";
import { db } from "@/db";
import {
  mediaItemAverageScoreSql,
  mediaItemRatingsCountSql,
} from "@/db/queries/media-item-rating-stats";
import { containsNormalizedSearchWordsSql } from "@/db/search";
import { mediaItemSearchCondition as catalogSearchCondition } from "@/db/queries/media-item-search";
import { runInDomainEventTransaction, type DbTransaction } from "@/db/transaction";
import {
  authorMediaExperiences,
  authorMediaStatuses,
  automoderationChecks,
  authors,
  contributionMediaItems,
  contributions,
  franchises,
  mediaItemFranchiseRemovalRequests,
  mediaItemEditorialSummaries,
  mediaItemFranchises,
  mediaItemMetadata,
  mediaItemGenres,
  mediaItemPlatforms,
  platforms,
  mediaItemProviderSnapshots,
  mediaItemTitleAliases,
  mediaCarriers,
  mediaItemRatingStats,
  mediaItems,
  mediaTypes,
  ratings,
  titleParts,
} from "@/db/schema";
import type { AuthorMediaStatus } from "@/lib/media/author-media-status";
import type { AdminMediaSort } from "@/lib/media/admin-editorial-summary";
import type { MediaType } from "@/lib/media/types";
import { normalizeSearchText } from "@/lib/search/normalize";
import { getMediaTypeCodeFilterSql } from "@/db/queries/media-types";
import type { PublicationStatus } from "@/lib/media/publication-status";
import { PUBLISHED_PUBLICATION_STATUS } from "@/lib/media/publication-status";
import { clampPage, getOffset, getTotalPages } from "@/lib/common/pagination";
import { resolveCoverUrl } from "@/lib/services/minio";
import type { CoverSourceInput } from "@/lib/covers/types";
import type {
  MediaItemDuplicateCheckInput,
  MediaItemDuplicateMatch,
} from "@/lib/media/media-item-duplicates";
import {
  getRelatedFranchiseSectionSources,
  RELATED_SERIES_ROW_LIMIT,
  type RelatedFranchiseSource,
} from "@/lib/media/related-franchises";

const publishedMediaItemCondition = eq(
  mediaItems.publicationStatus,
  PUBLISHED_PUBLICATION_STATUS,
);

export type MediaItemFranchiseLink = {
  id: number;
  code: string;
  title: string;
  originalTitle: string | null;
  publicationStatus: PublicationStatus;
  removalRequested?: boolean;
  path?: Array<{ id: number; code: string; title: string }>;
};

type MediaItemFranchiseLinkStatus = Pick<
  MediaItemFranchiseLink,
  "id" | "publicationStatus"
>;

export function normalizeMediaItemFranchises(
  franchisesValue: MediaItemFranchiseLink[] | null,
) {
  if (!franchisesValue) {
    return [];
  }

  const seenIds = new Set<number>();

  return franchisesValue.filter((franchise) => {
    if (seenIds.has(franchise.id)) {
      return false;
    }

    seenIds.add(franchise.id);
    return true;
  });
}

const franchisesJsonSql = (
  mediaItemId = mediaItems.id,
  publishedOnly = true,
  currentAuthorId?: number,
) => sql<MediaItemFranchiseLink[]>`coalesce((
  select jsonb_agg(
    jsonb_build_object(
      'id', ${franchises.id},
      'code', ${franchises.code},
      'title', ${franchises.title},
      'originalTitle', ${franchises.originalTitle},
      'publicationStatus', "media_item_franchises"."publication_status",
      'removalRequested', ${currentAuthorId
        ? sql`exists(select 1 from ${mediaItemFranchiseRemovalRequests}
          where ${mediaItemFranchiseRemovalRequests.mediaItemId} = ${mediaItemFranchises.mediaItemId}
            and ${mediaItemFranchiseRemovalRequests.franchiseId} = ${mediaItemFranchises.franchiseId})`
        : sql`false`},
      'path', (
        with recursive ancestors as (
          select ${franchises.id}, ${franchises.code}, ${franchises.title}, ${franchises.parentId}, 0 as depth
          union all
          select parent.id, parent.code, parent.title, parent.parent_id, ancestors.depth + 1
          from "franchises" parent
          inner join ancestors on parent.id = ancestors.parent_id
          where parent.publication_status = ${PUBLISHED_PUBLICATION_STATUS}
        )
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', id, 'code', code, 'title', title
        ) order by depth desc), '[]'::jsonb)
        from ancestors
      )
    )
    order by ${franchises.title}, ${franchises.code}
  )
  from ${mediaItemFranchises}
  inner join ${franchises} on ${franchises.id} = ${mediaItemFranchises.franchiseId}
  where ${mediaItemFranchises.mediaItemId} = ${mediaItemId}
    ${publishedOnly
      ? sql`and "franchises"."publication_status" = ${PUBLISHED_PUBLICATION_STATUS}
          and "media_item_franchises"."publication_status" = ${PUBLISHED_PUBLICATION_STATUS}`
      : currentAuthorId
        ? sql`and (
            ("franchises"."publication_status" = ${PUBLISHED_PUBLICATION_STATUS}
              and "media_item_franchises"."publication_status" = ${PUBLISHED_PUBLICATION_STATUS})
            or "media_item_franchises"."created_by_author_id" = ${currentAuthorId}
          )`
        : sql``}
), '[]'::jsonb)`;

const correlatedMediaItemIdSql = sql<number>`"media_items"."id"`;

const franchiseIdsSql = () => sql<number[]>`coalesce((
  select array_agg(${mediaItemFranchises.franchiseId} order by ${franchises.title}, ${franchises.code})
  from ${mediaItemFranchises}
  inner join ${franchises} on ${franchises.id} = ${mediaItemFranchises.franchiseId}
  where ${mediaItemFranchises.mediaItemId} = ${correlatedMediaItemIdSql}
), array[]::integer[])`;

const mediaItemTitleAliasesSql = () => sql<string[]>`coalesce((
  select jsonb_agg(${mediaItemTitleAliases.value} order by ${mediaItemTitleAliases.id})
  from ${mediaItemTitleAliases}
  where ${mediaItemTitleAliases.mediaItemId} = ${correlatedMediaItemIdSql}
), '[]'::jsonb)`;

const franchiseLinkStatusesSql = () => sql<MediaItemFranchiseLinkStatus[]>`coalesce((
  select jsonb_agg(
    jsonb_build_object(
      'id', ${mediaItemFranchises.franchiseId},
      'publicationStatus', ${mediaItemFranchises.publicationStatus}
    )
  )
  from ${mediaItemFranchises}
  where ${mediaItemFranchises.mediaItemId} = ${correlatedMediaItemIdSql}
), '[]'::jsonb)`;

function withResolvedFranchises<T extends { franchises: MediaItemFranchiseLink[] | null }>(
  item: T,
) {
  return {
    ...item,
    franchises: normalizeMediaItemFranchises(item.franchises),
  };
}

export async function setMediaItemFranchisesForExecutor(
  executor: Pick<typeof db, "delete" | "insert"> | Pick<DbTransaction, "delete" | "insert">,
  mediaItemId: number,
  franchiseIds: number[],
) {
  const uniqueFranchiseIds = await getMostSpecificFranchiseIds(franchiseIds);

  await executor
    .delete(mediaItemFranchises)
    .where(eq(mediaItemFranchises.mediaItemId, mediaItemId));

  if (uniqueFranchiseIds.length === 0) {
    return;
  }

  await executor.insert(mediaItemFranchises).values(
    uniqueFranchiseIds.map((franchiseId) => ({
      mediaItemId,
      franchiseId,
      publicationStatus: PUBLISHED_PUBLICATION_STATUS,
    })),
  );
}

async function getMostSpecificFranchiseIds(franchiseIds: number[]) {
  const uniqueFranchiseIds = [...new Set(franchiseIds)];

  if (uniqueFranchiseIds.length < 2) {
    return uniqueFranchiseIds;
  }

  const rows = await db.execute<{ ancestor_id: number }>(sql`
    with recursive ancestors as (
      select id, parent_id, id as descendant_id
      from ${franchises}
      where ${franchises.id} in ${uniqueFranchiseIds}
      union all
      select parent.id, parent.parent_id, ancestors.descendant_id
      from ${franchises} parent
      inner join ancestors on parent.id = ancestors.parent_id
    )
    select distinct ancestor_id
    from (
      select id as ancestor_id
      from ancestors
      where id <> descendant_id
    ) nested
  `);
  const ancestorIds = new Set(rows.map((row) => row.ancestor_id));

  return uniqueFranchiseIds.filter((id) => !ancestorIds.has(id));
}

export async function setMediaItemTitleAliasesForExecutor(
  executor: Pick<typeof db, "delete" | "insert"> | Pick<DbTransaction, "delete" | "insert">,
  mediaItemId: number,
  aliases: string[],
) {
  await executor
    .delete(mediaItemTitleAliases)
    .where(eq(mediaItemTitleAliases.mediaItemId, mediaItemId));

  if (aliases.length > 0) {
    await executor.insert(mediaItemTitleAliases).values(
      aliases.map((value) => ({ mediaItemId, value })),
    );
  }
}

const currentAuthorScoreSql = (currentAuthorId?: number) =>
  currentAuthorId
    ? sql<number | null>`(
        select ${ratings.score}
        from ${ratings}
        where ${ratings.mediaItemId} = ${mediaItems.id}
          and ${ratings.authorId} = ${currentAuthorId}
              and ${ratings.partId} is null
        limit 1
      )`
    : sql<number | null>`null`;

const currentAuthorStatusSql = (currentAuthorId?: number) =>
  currentAuthorId
    ? sql<AuthorMediaStatus | null>`(
        select ${authorMediaStatuses.status}
        from ${authorMediaStatuses}
        where ${authorMediaStatuses.mediaItemId} = ${mediaItems.id}
          and ${authorMediaStatuses.authorId} = ${currentAuthorId}
        limit 1
      )`
    : sql<AuthorMediaStatus | null>`null`;

const currentAuthorRatedAtSql = (currentAuthorId?: number) =>
  currentAuthorId
    ? sql<Date | null>`(
        select min(${ratings.createdAt})
        from ${ratings}
        where ${ratings.mediaItemId} = ${mediaItems.id}
          and ${ratings.authorId} = ${currentAuthorId}
        limit 1
      )`
    : sql<Date | null>`null`;

const currentAuthorRatingUpdatedAtSql = (currentAuthorId?: number) =>
  currentAuthorId
    ? sql<Date | null>`(
        select max(${ratings.updatedAt})
        from ${ratings}
        where ${ratings.mediaItemId} = ${mediaItems.id}
          and ${ratings.authorId} = ${currentAuthorId}
        limit 1
      )`
    : sql<Date | null>`null`;

const currentAuthorFirstExperiencedAtSql = (currentAuthorId?: number) =>
  currentAuthorId
    ? sql<string | null>`(
        select ${authorMediaExperiences.firstExperiencedAt}
        from ${authorMediaExperiences}
        where ${authorMediaExperiences.mediaItemId} = ${mediaItems.id}
          and ${authorMediaExperiences.authorId} = ${currentAuthorId}
        limit 1
      )`
    : sql<string | null>`null`;

const currentAuthorFirstExperiencedPrecisionSql = (currentAuthorId?: number) =>
  currentAuthorId
    ? sql<"year" | "month" | "day" | null>`(
        select ${authorMediaExperiences.firstExperiencedPrecision}
        from ${authorMediaExperiences}
        where ${authorMediaExperiences.mediaItemId} = ${mediaItems.id}
          and ${authorMediaExperiences.authorId} = ${currentAuthorId}
        limit 1
      )`
    : sql<"year" | "month" | "day" | null>`null`;



const currentAuthorRatingExistsCondition = (currentAuthorId: number) =>
  exists(
    db
      .select({ id: ratings.id })
      .from(ratings)
      .where(and(eq(ratings.mediaItemId, mediaItems.id), eq(ratings.authorId, currentAuthorId))),
  );

const currentAuthorStatusCondition = (currentAuthorId: number, status: AuthorMediaStatus) =>
  exists(
    db
      .select({ id: authorMediaStatuses.id })
      .from(authorMediaStatuses)
      .where(
        and(
          eq(authorMediaStatuses.mediaItemId, mediaItems.id),
          eq(authorMediaStatuses.authorId, currentAuthorId),
          eq(authorMediaStatuses.status, status),
        ),
      ),
  );

const catalogSeriesCondition = (seriesId: number, includeDescendants = true) =>
  includeDescendants
    ? inArray(mediaItems.id, sql`(${publishedSeriesMediaItemIdsSql(sql`${seriesId}`)})`)
    : publishedSeriesMembershipSql(sql`"media_items"."id"`, sql`${seriesId}`, false);

function catalogGenreCondition(genreId: number) {
  return exists(db.select({ id: mediaItemGenres.genreId }).from(mediaItemGenres)
    .where(and(eq(mediaItemGenres.mediaItemId, mediaItems.id), eq(mediaItemGenres.genreId, genreId),
      sql`exists (select 1 from genres filter_genre where filter_genre.id = ${mediaItemGenres.genreId}
        and filter_genre.is_active = true
        and ${visibleGenreSql(sql`"media_items"."id"`, sql`filter_genre.replacement_franchise_id`, sql`filter_genre.replacement_tag_id`)})`)));
}

function catalogPlatformCondition(platformId: number) {
  return and(eq(mediaItems.mediaType, "game"), exists(db.select({ id: mediaItemPlatforms.platformId }).from(mediaItemPlatforms)
    .innerJoin(platforms, eq(platforms.id, mediaItemPlatforms.platformId))
    .where(and(eq(mediaItemPlatforms.mediaItemId, mediaItems.id), eq(mediaItemPlatforms.platformId, platformId), eq(platforms.isActive, true)))));
}

/** «Все» unions direct credits with works. A role stays credits-only. Works scope stays works-only. */
export function creatorArchiveCondition(input: {
  creatorId: number;
  creatorRole?: string;
  creatorSourceMediaTypeCodes?: readonly string[];
  creatorIncludedWorksMediaTypeCodes?: readonly string[];
}) {
  if (input.creatorSourceMediaTypeCodes) {
    return creatorWorksCondition(input.creatorId, input.creatorSourceMediaTypeCodes);
  }
  const credits = creatorCondition(input.creatorId, undefined, input.creatorRole);
  if (input.creatorRole || !input.creatorIncludedWorksMediaTypeCodes?.length) return credits;
  return or(credits, creatorWorksCondition(input.creatorId, input.creatorIncludedWorksMediaTypeCodes))!;
}

function catalogFilterConditions(input: {
  authorRatingFilter: AuthorRatingFilter;
  currentAuthorId?: number;
  ratedByAuthorId?: number;
  wantedByAuthorId?: number;
  enabledMediaTypeCodes: readonly string[];
  mediaTypeFilter: MediaTypeFilter;
  seriesId?: number;
  tagId?: number;
  includeSeriesDescendants?: boolean;
  genreId?: number;
  platformId?: number;
  creatorId?: number;
  creatorRole?: string;
  creatorSourceMediaTypeCodes?: readonly string[];
  creatorIncludedWorksMediaTypeCodes?: readonly string[];
  searchQuery: string;
  yearFilter: CatalogYearFilter;
  yearMode: CatalogYearMode;
}) {
  const conditions: SQL[] = [
    publishedMediaItemCondition,
    getMediaTypeCodeFilterSql(mediaItems.mediaType, input.enabledMediaTypeCodes),
  ];
  const searchCondition = catalogSearchCondition(input.searchQuery, false);

  if (searchCondition) {
    conditions.push(searchCondition);
  }

  if (input.mediaTypeFilter !== "all") {
    conditions.push(eq(mediaItems.mediaType, input.mediaTypeFilter));
  }

  if (input.platformId) conditions.push(catalogPlatformCondition(input.platformId)!);
  if (input.genreId) conditions.push(catalogGenreCondition(input.genreId));
  if (input.creatorId) conditions.push(creatorArchiveCondition({
    creatorId: input.creatorId,
    creatorRole: input.creatorRole,
    creatorSourceMediaTypeCodes: input.creatorSourceMediaTypeCodes,
    creatorIncludedWorksMediaTypeCodes: input.creatorIncludedWorksMediaTypeCodes,
  }));

  if (input.tagId) conditions.push(inArray(mediaItems.id, sql`(${catalogTagMediaItemIdsSql(sql`${input.tagId}`, input.currentAuthorId)})`));
  if (input.seriesId) {
    conditions.push(catalogSeriesCondition(input.seriesId, input.includeSeriesDescendants));
  }

  if (input.ratedByAuthorId) {
    conditions.push(currentAuthorRatingExistsCondition(input.ratedByAuthorId));
  }

  if (input.wantedByAuthorId) {
    conditions.push(currentAuthorStatusCondition(input.wantedByAuthorId, "wanted"));
  }

  if (!input.ratedByAuthorId && !input.wantedByAuthorId && input.currentAuthorId && input.authorRatingFilter !== "all") {
    const ratingExistsCondition = currentAuthorRatingExistsCondition(input.currentAuthorId);

    if (input.authorRatingFilter === "rated") {
      conditions.push(ratingExistsCondition);
    } else if (input.authorRatingFilter === "wanted") {
      conditions.push(currentAuthorStatusCondition(input.currentAuthorId, input.authorRatingFilter));
    } else {
      conditions.push(not(ratingExistsCondition));
    }
  }

  if (input.yearFilter !== null) {
    const yearSubjectAuthorId = input.yearMode === "experience"
      ? (input.ratedByAuthorId ? undefined : input.currentAuthorId)
      : input.ratedByAuthorId ?? input.currentAuthorId;
    conditions.push(catalogYearCondition(
      input.yearFilter,
      input.yearMode,
      yearSubjectAuthorId,
    ));
  }

  return and(...conditions)!;
}

function catalogYearCondition(
  yearFilter: number,
  yearMode: CatalogYearMode,
  currentAuthorId?: number,
) {
  if (yearMode === "experience" && currentAuthorId) {
    return exists(
      db
        .select({ id: authorMediaExperiences.id })
        .from(authorMediaExperiences)
        .where(
          and(
            eq(authorMediaExperiences.mediaItemId, mediaItems.id),
            eq(authorMediaExperiences.authorId, currentAuthorId),
            sql`extract(year from ${authorMediaExperiences.firstExperiencedAt}) = ${yearFilter}`,
          ),
        ),
    );
  }

  if (yearMode === "rating" && currentAuthorId) {
    return exists(
      db
        .select({ id: ratings.id })
        .from(ratings)
        .where(
          and(
            eq(ratings.mediaItemId, mediaItems.id),
            eq(ratings.authorId, currentAuthorId),
            sql`extract(year from ${ratings.createdAt}) = ${yearFilter}`,
          ),
        ),
    );
  }

  return eq(mediaItems.releaseYear, yearFilter);
}

function catalogOrderBy(
  sort: CatalogSort,
  direction: CatalogSortDirection,
  currentAuthorId?: number,
  ratedByAuthorId?: number,
  tieBreakById = false,
) {
  const ratingSubjectAuthorId = ratedByAuthorId ?? currentAuthorId;
  const titleOrder = direction === "asc" ? asc(mediaItems.title) : desc(mediaItems.title);
  const idOrder = tieBreakById ? [asc(mediaItems.id)] : [];
  const secondaryOrder = [asc(mediaItems.title), ...idOrder];

  if (sort === "created_at") {
    return [
      direction === "asc" ? asc(mediaItems.createdAt) : desc(mediaItems.createdAt),
      ...secondaryOrder,
    ];
  }

  if (sort === "release_year") {
    return [
      direction === "asc"
        ? sql`${mediaItems.releaseYear} asc nulls last`
        : sql`${mediaItems.releaseYear} desc nulls last`,
      ...secondaryOrder,
    ];
  }

  if (sort === "average_score") {
    return [
      direction === "asc"
        ? sql`${mediaItemAverageScoreSql} asc nulls last`
        : sql`${mediaItemAverageScoreSql} desc nulls last`,
      ...secondaryOrder,
    ];
  }

  if (sort === "ratings_count") {
    return [
      direction === "asc" ? asc(mediaItemRatingsCountSql) : desc(mediaItemRatingsCountSql),
      ...secondaryOrder,
    ];
  }

  if (sort === "my_rating_score" && ratingSubjectAuthorId) {
    return [
      direction === "asc"
        ? sql`${currentAuthorScoreSql(ratingSubjectAuthorId)} asc nulls last`
        : sql`${currentAuthorScoreSql(ratingSubjectAuthorId)} desc nulls last`,
      ...secondaryOrder,
    ];
  }

  if (sort === "my_rating_date" && ratingSubjectAuthorId) {
    const ratingDateSql = ratedByAuthorId
      ? currentAuthorRatingUpdatedAtSql(ratingSubjectAuthorId)
      : currentAuthorRatedAtSql(ratingSubjectAuthorId);
    return [
      direction === "asc"
        ? sql`${ratingDateSql} asc nulls last`
        : sql`${ratingDateSql} desc nulls last`,
      asc(mediaItems.title),
      asc(mediaItems.id),
    ];
  }

  if (sort === "my_first_experience_year" && currentAuthorId && !ratedByAuthorId) {
    return [
      direction === "asc"
        ? sql`${currentAuthorFirstExperiencedAtSql(currentAuthorId)} asc nulls last`
        : sql`${currentAuthorFirstExperiencedAtSql(currentAuthorId)} desc nulls last`,
      ...secondaryOrder,
    ];
  }

  return [titleOrder, ...idOrder];
}

const catalogMediaItemsQuery = (input: {
  currentAuthorId?: number;
  ratedByAuthorId?: number;
  filterCondition: SQL;
  page: number;
  pageSize: number;
  sort: CatalogSort;
  sortDirection: CatalogSortDirection;
}) => {
  const orderBy = catalogOrderBy(
    input.sort,
    input.sortDirection,
    input.currentAuthorId,
    input.ratedByAuthorId,
    true,
  );
  const pageKeys = db.select({ id: mediaItems.id }).from(mediaItems).$dynamic();
  if (input.sort === "average_score" || input.sort === "ratings_count") {
    pageKeys.leftJoin(mediaItemRatingStats, eq(mediaItemRatingStats.mediaItemId, mediaItems.id));
  }
  // Apply the page boundary before evaluating the card projection.
  const selectedPage = pageKeys
    .where(input.filterCondition)
    .orderBy(...orderBy)
    .limit(input.pageSize)
    .offset(getOffset(input.page, input.pageSize))
    .as("archive_page_keys");

  return db
    .select({
      id: mediaItems.id,
      createdAt: mediaItems.createdAt,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      aliases: mediaItemTitleAliasesSql(),
      description: mediaItems.description,
      mediaType: mediaItems.mediaType,
      franchises: franchisesJsonSql(),
      franchiseLinkStatuses: input.currentAuthorId
        ? franchiseLinkStatusesSql()
        : sql<MediaItemFranchiseLinkStatus[]>`'[]'::jsonb`,
      mediaCarrierCode: mediaCarriers.code,
      mediaCarrierName: mediaCarriers.name,
      releaseYear: mediaItems.releaseYear,
      metadataFacts: mediaMetadataFactsSql(),
      platforms: publicMediaItemPlatformsJsonSql(),
      writerCreators: entryWriterCreatorsJsonSql(),
      entryCreators: entryCreatorsJsonSql(),
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverSourceProvider: mediaItems.coverSourceProvider,
      coverSourcePageUrl: mediaItems.coverSourcePageUrl,
      coverAttribution: mediaItems.coverAttribution,
      averageScore: mediaItemAverageScoreSql,
      ratingsCount: mediaItemRatingsCountSql,
      currentAuthorScore: currentAuthorScoreSql(input.currentAuthorId),
      ratedByAuthorScore: currentAuthorScoreSql(input.ratedByAuthorId),
      currentAuthorStatus: currentAuthorStatusSql(input.currentAuthorId),
      currentAuthorRatedAt: currentAuthorRatedAtSql(input.currentAuthorId),
      currentAuthorFirstExperiencedAt: currentAuthorFirstExperiencedAtSql(
        input.currentAuthorId,
      ),
      currentAuthorFirstExperiencedPrecision: currentAuthorFirstExperiencedPrecisionSql(
        input.currentAuthorId,
      ),
    })
    .from(selectedPage)
    .innerJoin(mediaItems, eq(mediaItems.id, selectedPage.id))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, mediaItems.id))
    .leftJoin(mediaItemRatingStats, eq(mediaItemRatingStats.mediaItemId, mediaItems.id))
    .orderBy(...orderBy);
};

export type CatalogMediaItem = Awaited<
  ReturnType<typeof getCatalogMediaItems>
>["items"][number];

export async function getCatalogMediaItems(input: {
  authorRatingFilter: AuthorRatingFilter;
  currentAuthorId?: number;
  ratedByAuthorId?: number;
  wantedByAuthorId?: number;
  enabledMediaTypeCodes: readonly string[];
  mediaTypeFilter: MediaTypeFilter;
  page: number;
  pageSize: number;
  searchQuery: string;
  seriesId?: number;
  tagId?: number;
  includeSeriesDescendants?: boolean;
  genreId?: number;
  platformId?: number;
  creatorId?: number;
  creatorRole?: string;
  creatorSourceMediaTypeCodes?: readonly string[];
  creatorIncludedWorksMediaTypeCodes?: readonly string[];
  sort: CatalogSort;
  sortDirection: CatalogSortDirection;
  yearFilter: CatalogYearFilter;
  yearMode: CatalogYearMode;
}) {
  const filterCondition = catalogFilterConditions(input);
  const [{ totalCount }] = await db
    .select({ totalCount: sql<number>`count(*)::int` })
    .from(mediaItems)
    .where(filterCondition);
  const totalPages = getTotalPages(totalCount, input.pageSize);
  const page = clampPage(input.page, totalPages);
  const items = await catalogMediaItemsQuery({ ...input, filterCondition, page });
  const tagsByItem = await getVisibleMediaItemTagsForItems(items.map(item => item.id), input.currentAuthorId);

  return {
    items: items.map((item) => ({
      ...withResolvedFranchises(item),
      tags: tagsByItem.get(item.id) ?? [],
      coverUrl: resolveCoverUrl(item.coverUrl),
      coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
    })),
    page,
    pageSize: input.pageSize,
    totalCount,
    totalPages,
  };
}

export async function getCatalogMediaTypeCounts(input: {
  authorRatingFilter: AuthorRatingFilter;
  currentAuthorId?: number;
  ratedByAuthorId?: number;
  wantedByAuthorId?: number;
  enabledMediaTypeCodes: readonly string[];
  searchQuery: string;
  seriesId?: number;
  tagId?: number;
  includeSeriesDescendants?: boolean;
  genreId?: number;
  platformId?: number;
  creatorId?: number;
  creatorRole?: string;
  creatorSourceMediaTypeCodes?: readonly string[];
  creatorIncludedWorksMediaTypeCodes?: readonly string[];
  yearFilter: CatalogYearFilter;
  yearMode: CatalogYearMode;
}) {
  const filterCondition = catalogFilterConditions({
    ...input,
    mediaTypeFilter: "all",
  });

  return db
    .select({
      mediaType: mediaItems.mediaType,
      count: sql<number>`count(*)::int`,
    })
    .from(mediaItems)
    .where(filterCondition)
    .groupBy(mediaItems.mediaType);
}

export async function getPublishedMediaTypeCounts() {
  return db
    .select({
      mediaType: mediaItems.mediaType,
      count: sql<number>`count(*)::int`,
    })
    .from(mediaItems)
    .where(publishedMediaItemCondition)
    .groupBy(mediaItems.mediaType);
}

export async function getCatalogReleaseYearBounds(enabledMediaTypeCodes: readonly string[], genreId?: number, creatorId?: number, platformId?: number, creatorRole?: string, creatorSourceMediaTypeCodes?: readonly string[], creatorIncludedWorksMediaTypeCodes?: readonly string[]) {
  const [bounds] = await db
    .select({
      minReleaseYear: sql<number | null>`min(${mediaItems.releaseYear})::int`,
    })
    .from(mediaItems)
    .where(and(
      publishedMediaItemCondition,
      getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      genreId ? catalogGenreCondition(genreId) : undefined,
      platformId ? catalogPlatformCondition(platformId) : undefined,
      creatorId ? creatorArchiveCondition({
        creatorId,
        creatorRole,
        creatorSourceMediaTypeCodes,
        creatorIncludedWorksMediaTypeCodes,
      }) : undefined,
    ));

  return {
    minReleaseYear: bounds?.minReleaseYear ?? null,
  };
}

export async function getAuthorPublishedMediaItemCount(
  authorId: number,
  enabledMediaTypeCodes: readonly string[],
) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(mediaItems)
    .where(
      and(
        eq(mediaItems.createdByAuthorId, authorId),
        publishedMediaItemCondition,
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ),
    );

  return row?.count ?? 0;
}

export async function getAuthorMediaItems(
  authorId: number,
  enabledMediaTypeCodes: readonly string[],
) {
  return db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      mediaType: mediaItems.mediaType,
      mediaCarrierCode: mediaCarriers.code,
      mediaCarrierName: mediaCarriers.name,
      releaseYear: mediaItems.releaseYear,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverSourceProvider: mediaItems.coverSourceProvider,
      coverSourceExternalId: mediaItems.coverSourceExternalId,
      coverSourcePageUrl: mediaItems.coverSourcePageUrl,
      coverAttribution: mediaItems.coverAttribution,
      publicationStatus: mediaItems.publicationStatus,
      adminNote: mediaItems.adminNote,
      updatedAt: mediaItems.updatedAt,
    })
    .from(mediaItems)
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .where(
      and(
        eq(mediaItems.createdByAuthorId, authorId),
        ne(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ),
    )
    .orderBy(asc(mediaItems.title));
}

function adminMediaFilterConditions(input: {
  authorId?: number;
  mediaCarrierId?: number;
  metadataFilter?: "absent" | "missing";
  status?: "published" | "private";
  seriesBinding?: "missing";
  mediaTypeFilter: MediaTypeFilter;
  searchQuery: string;
}) {
  const conditions: SQL[] = [];
  const searchCondition = catalogSearchCondition(input.searchQuery);

  if (searchCondition) {
    conditions.push(searchCondition);
  }

  if (input.mediaTypeFilter !== "all") {
    conditions.push(eq(mediaItems.mediaType, input.mediaTypeFilter));
  }

  if (input.mediaCarrierId) {
    conditions.push(eq(mediaItems.mediaCarrierId, input.mediaCarrierId));
  }

  if (input.authorId) {
    conditions.push(eq(mediaItems.createdByAuthorId, input.authorId));
  }

  if (input.status) conditions.push(eq(mediaItems.publicationStatus, input.status));
  if (input.seriesBinding === "missing") conditions.push(missingGenreSeriesBindingSql());

  if (input.metadataFilter) {
    if (input.metadataFilter === "missing") {
      conditions.push(isNotNull(mediaItems.metadataAttemptedAt));
    }
    conditions.push(sql`not exists (
      select 1 from ${mediaItemMetadata}
      where ${mediaItemMetadata.mediaItemId} = ${mediaItems.id}
        and ${mediaMetadataFactsSql()} <> '{}'::jsonb
    )`);
  }

  return conditions.length > 0 ? and(...conditions) : undefined;
}

export async function getAdminMediaItems(input: {
  authorId?: number;
  mediaCarrierId?: number;
  metadataFilter?: "absent" | "missing";
  status?: "published" | "private";
  seriesBinding?: "missing";
  mediaTypeFilter: MediaTypeFilter;
  page: number;
  pageSize: number;
  searchQuery: string;
  sort: AdminMediaSort;
  sortDirection?: CatalogSortDirection;
}) {
  const filterCondition = adminMediaFilterConditions(input);
  const [{ totalCount }] = await db
    .select({ totalCount: sql<number>`count(*)::int` })
    .from(mediaItems)
    .where(filterCondition);
  const totalPages = getTotalPages(totalCount, input.pageSize);
  const page = clampPage(input.page, totalPages);
  const items = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      description: mediaItems.description,
      metadataFacts: mediaMetadataFactsSql(),
      platforms: publicMediaItemPlatformsJsonSql(),
      writerCreators: entryWriterCreatorsJsonSql(),
      entryCreators: entryCreatorsJsonSql(),
      metadataAttemptedAt: mediaItems.metadataAttemptedAt,
      metadataIssueCode: mediaItems.metadataIssueCode,
      editorialSummaryStatus: mediaItemEditorialSummaries.status,
      editorialSummarySourceHash: mediaItemEditorialSummaries.sourceHash,
      editorialSummaryLocked: mediaItemEditorialSummaries.locked,
      editorialSummaryAttemptedAt: mediaItemEditorialSummaries.attemptedAt,
      mediaType: mediaItems.mediaType,
      franchises: franchisesJsonSql(mediaItems.id, false),
      mediaCarrierCode: mediaCarriers.code,
      mediaCarrierName: mediaCarriers.name,
      releaseYear: mediaItems.releaseYear,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      publicationStatus: mediaItems.publicationStatus,
      createdByAuthorId: mediaItems.createdByAuthorId,
      authorName: authors.name,
      authorCode: authors.code,
      averageScore: mediaItemAverageScoreSql,
      ratingsCount: mediaItemRatingsCountSql,
      currentAuthorScore: sql<number | null>`null`,
    })
    .from(mediaItems)
    .leftJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, mediaItems.id))
    .leftJoin(mediaItemEditorialSummaries, eq(mediaItemEditorialSummaries.mediaItemId, mediaItems.id))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(authors, eq(authors.id, mediaItems.createdByAuthorId))
    .leftJoin(mediaItemRatingStats, eq(mediaItemRatingStats.mediaItemId, mediaItems.id))
    .where(filterCondition)
    .orderBy(...(input.sort === "editorial_attempted_at"
      ? [sql`${mediaItemEditorialSummaries.attemptedAt} desc nulls last`, asc(mediaItems.title), asc(mediaItems.id)]
      : catalogOrderBy(input.sort, input.sortDirection ?? DEFAULT_CATALOG_SORT_DIRECTIONS[input.sort])))
    .limit(input.pageSize)
    .offset(getOffset(page, input.pageSize));

  return {
    items: items.map((item) => ({
      ...withResolvedFranchises(item),
      coverUrl: resolveCoverUrl(item.coverUrl),
      coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
    })),
    page,
    pageSize: input.pageSize,
    totalCount,
    totalPages,
  };
}

export async function getAdminMediaTypeCounts(input?: { authorId?: number; status?: "published" | "private" }) {
  return db
    .select({
      mediaType: mediaItems.mediaType,
      count: sql<number>`count(*)::int`,
    })
    .from(mediaItems)
    .where(and(
      input?.authorId ? eq(mediaItems.createdByAuthorId, input.authorId) : undefined,
      input?.status ? eq(mediaItems.publicationStatus, input.status) : undefined,
    ))
    .groupBy(mediaItems.mediaType);
}

type MediaItemLimitUsageExecutor = Pick<typeof db, "select"> | Pick<DbTransaction, "select">;

export async function getAuthorPrivateMediaItemLimitUsageForExecutor(
  executor: MediaItemLimitUsageExecutor,
  input: {
    authorId: number;
    since: Date;
  },
) {
  const privateMediaItemCondition = eq(mediaItems.publicationStatus, "private");

  const [usage] = await executor
    .select({
      totalCount: sql<number>`count(*) filter (where ${privateMediaItemCondition})::int`,
      recentCount: sql<number>`count(*) filter (where ${and(
        privateMediaItemCondition,
        gte(mediaItems.createdAt, input.since),
      )})::int`,
    })
    .from(mediaItems)
    .where(eq(mediaItems.createdByAuthorId, input.authorId));

  return {
    totalCount: usage?.totalCount ?? 0,
    recentCount: usage?.recentCount ?? 0,
  };
}

export async function getAuthorPrivateMediaItemLimitUsage(input: {
  authorId: number;
  since: Date;
}) {
  return getAuthorPrivateMediaItemLimitUsageForExecutor(db, input);
}

function mediaItemDuplicateSearchCondition(input: DuplicateNames) {
  const searchTerms = [...new Set([input.title, input.originalTitle, ...(input.aliases ?? [])]
    .map((value) => normalizeSearchText(value ?? ""))
    .filter((value) => value.length >= 2))];

  if (searchTerms.length === 0) return undefined;

  return or(
    ...searchTerms.flatMap((searchTerm) => [
      containsNormalizedSearchWordsSql(mediaItems.title, searchTerm),
      containsNormalizedSearchWordsSql(mediaItems.originalTitle, searchTerm),
      containsNormalizedSearchWordsSql(mediaItems.code, searchTerm),
    ]),
    exists(
      db.select({ id: mediaItemTitleAliases.id }).from(mediaItemTitleAliases)
        .where(and(
          eq(mediaItemTitleAliases.mediaItemId, mediaItems.id),
          or(...searchTerms.map((term) => containsNormalizedSearchWordsSql(mediaItemTitleAliases.value, term))),
        )),
    ),
  );
}

type DuplicateNames = Pick<MediaItemDuplicateCheckInput, "title" | "originalTitle" | "aliases">;

function publishedDuplicateCandidatesQuery(searchCondition: SQL, index: number,
  mediaType?: MediaType, excludeMediaItemId?: number, executor: DbTransaction | typeof db = db) {
  return executor.select({
    inputIndex: sql<number>`${index}::int`.as("input_index"),
    id: mediaItems.id,
    code: mediaItems.code,
    title: mediaItems.title,
    originalTitle: mediaItems.originalTitle,
    aliases: mediaItemTitleAliasesSql(),
    mediaType: mediaItems.mediaType,
    releaseYear: mediaItems.releaseYear,
  })
    .from(mediaItems)
    .where(and(
      publishedMediaItemCondition,
      mediaType ? eq(mediaItems.mediaType, mediaType) : undefined,
      excludeMediaItemId ? ne(mediaItems.id, excludeMediaItemId) : undefined,
      searchCondition,
    ))
    .orderBy(asc(mediaItems.title), asc(mediaItems.code))
    .limit(10);
}

export async function findPublishedMediaItemDuplicateCandidates(
  input: MediaItemDuplicateCheckInput,
): Promise<MediaItemDuplicateMatch[]> {
  const condition = mediaItemDuplicateSearchCondition(input);
  if (!condition) return [];
  const matches = await publishedDuplicateCandidatesQuery(condition, 0, input.mediaType, input.excludeMediaItemId);
  const links = input.mediaType === "game" && matches.length
    ? await db.select({ mediaItemId: mediaItemPlatforms.mediaItemId, platformId: mediaItemPlatforms.platformId })
      .from(mediaItemPlatforms).where(inArray(mediaItemPlatforms.mediaItemId, matches.map((match) => match.id)))
    : [];
  return matches.map(({ id, code, title, originalTitle, aliases, mediaType, releaseYear }) =>
    ({ id, code, title, originalTitle, aliases, mediaType, releaseYear,
      platformIds: links.filter((link) => link.mediaItemId === id).map((link) => link.platformId) }));
}

const DUPLICATE_BATCH_SIZE = 10;

/** The import searches the published archive across providers and media types. */
export function publishedDuplicateBatchQuery(inputs: readonly DuplicateNames[], executor: DbTransaction | typeof db = db) {
  const queries = inputs.flatMap((input, index) => {
    const condition = mediaItemDuplicateSearchCondition(input);
    return condition ? [publishedDuplicateCandidatesQuery(condition, index, undefined, undefined, executor)] : [];
  });
  const [first, second, ...rest] = queries;
  return first && (second ? unionAll(first, second, ...rest) : first);
}

export async function findPublishedMediaItemDuplicateCandidatesBatch(inputs: readonly DuplicateNames[], executor: DbTransaction | typeof db = db) {
  const results: MediaItemDuplicateMatch[][] = inputs.map(() => []);
  for (let offset = 0; offset < inputs.length; offset += DUPLICATE_BATCH_SIZE) {
    const query = publishedDuplicateBatchQuery(inputs.slice(offset, offset + DUPLICATE_BATCH_SIZE), executor);
    if (!query) continue;
    for (const { inputIndex, ...match } of await query) results[offset + inputIndex].push(match);
  }
  return results;
}

export type AuthorMediaItemInput = {
  afterWrite?: (tx:DbTransaction,mediaItemId:number)=>Promise<void>;
  aliases?: string[];
  authorId: number;
  code: string;
  title: string;
  originalTitle: string | null;
  description: string | null;
  mediaType: MediaType;
  franchiseIds: number[];
  mediaCarrierId: number | null;
  releaseYear: number | null;
  coverUrl: string | null;
  coverThumbUrl: string | null;
  coverSource: CoverSourceInput;
};

export async function createAuthorMediaItem(input: AuthorMediaItemInput) {
  await db.transaction(async (tx) => {
    await lockClassificationMutations(tx);
    const [item] = await tx
      .insert(mediaItems)
      .values({
        code: input.code,
        title: input.title,
        originalTitle: input.originalTitle,
        description: input.description,
        mediaType: input.mediaType,
        mediaCarrierId: input.mediaCarrierId,
        releaseYear: input.releaseYear,
        coverUrl: input.coverUrl,
        coverThumbUrl: input.coverThumbUrl,
        coverSourceProvider: input.coverSource.provider,
        coverSourceExternalId: input.coverSource.externalId,
        coverSourcePageUrl: input.coverSource.pageUrl,
        coverAttribution: input.coverSource.attribution ?? null,
        coverImageType: persistedCoverImageType(input.mediaType, input.coverSource),
        createdByAuthorId: input.authorId,
        publicationStatus: "private",
      })
      .returning({ id: mediaItems.id });

    if (input.franchiseIds.length) await requireFranchiseManagerForExecutor(tx, input.authorId);
    await setMediaItemFranchisesForExecutor(tx, item.id, input.franchiseIds);
    await setMediaItemTitleAliasesForExecutor(tx, item.id, input.aliases ?? []);
    await input.afterWrite?.(tx,item.id);
  });
}

export async function createAdminMediaItem(input: Omit<AuthorMediaItemInput, "authorId"> & {
  authorId: number;
}) {
  return runInDomainEventTransaction(async (tx, appendEvent) => {
    await lockClassificationMutations(tx);
    const [item] = await tx
      .insert(mediaItems)
      .values({
        code: input.code,
        title: input.title,
        originalTitle: input.originalTitle,
        description: input.description,
        mediaType: input.mediaType,
        mediaCarrierId: input.mediaCarrierId,
        releaseYear: input.releaseYear,
        coverUrl: input.coverUrl,
        coverThumbUrl: input.coverThumbUrl,
        coverSourceProvider: input.coverSource.provider,
        coverSourceExternalId: input.coverSource.externalId,
        coverSourcePageUrl: input.coverSource.pageUrl,
        coverAttribution: input.coverSource.attribution ?? null,
        coverImageType: persistedCoverImageType(input.mediaType, input.coverSource),
        createdByAuthorId: input.authorId,
        publicationStatus: "published",
      })
      .returning({
        id: mediaItems.id,
        code: mediaItems.code,
        coverUrl: mediaItems.coverUrl,
        coverThumbUrl: mediaItems.coverThumbUrl,
        coverImageType: mediaItems.coverImageType,
      });

    await setMediaItemFranchisesForExecutor(tx, item.id, input.franchiseIds);
    await setMediaItemTitleAliasesForExecutor(tx, item.id, input.aliases ?? []);
    await input.afterWrite?.(tx,item.id);

    await appendEvent({
      actorAuthorId: null,
      aggregateId: String(item.id),
      aggregateType: "media-item",
      payload: { mediaItemId: item.id },
      type: "media.published",
    });

    return item;
  });
}

export async function getAuthorMediaItemForEdit(authorId: number, mediaItemId: number) {
  const [item] = await db
    .select({
      genres: mediaItemGenresJsonSql(),
      platforms: mediaItemPlatformsJsonSql(),
      id: mediaItems.id,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      aliases: mediaItemTitleAliasesSql(),
      description: mediaItems.description,
      mediaType: mediaItems.mediaType,
      franchiseIds: franchiseIdsSql(),
      mediaCarrierId: mediaItems.mediaCarrierId,
      releaseYear: mediaItems.releaseYear,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverSourceProvider: mediaItems.coverSourceProvider,
      coverSourceExternalId: mediaItems.coverSourceExternalId,
      coverSourcePageUrl: mediaItems.coverSourcePageUrl,
      coverAttribution: mediaItems.coverAttribution,
      publicationStatus: mediaItems.publicationStatus,
      adminNote: mediaItems.adminNote,
    })
    .from(mediaItems)
    .where(and(eq(mediaItems.id, mediaItemId), eq(mediaItems.createdByAuthorId, authorId)))
    .limit(1);

  return item ?? null;
}

export async function getAdminMediaItemForEdit(mediaItemId: number) {
  const [item] = await db
    .select({
      genres: mediaItemGenresJsonSql(),
      platforms: mediaItemPlatformsJsonSql(),
      id: mediaItems.id,
      metadataSearchDisabled: mediaItems.metadataSearchDisabled,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      aliases: mediaItemTitleAliasesSql(),
      description: mediaItems.description,
      mediaType: mediaItems.mediaType,
      franchiseIds: franchiseIdsSql(),
      mediaCarrierId: mediaItems.mediaCarrierId,
      releaseYear: mediaItems.releaseYear,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverSourceProvider: mediaItems.coverSourceProvider,
      coverSourceExternalId: mediaItems.coverSourceExternalId,
      coverSourcePageUrl: mediaItems.coverSourcePageUrl,
      coverAttribution: mediaItems.coverAttribution,
      publicationStatus: mediaItems.publicationStatus,
      adminNote: mediaItems.adminNote,
      createdByAuthorId: mediaItems.createdByAuthorId,
      authorName: authors.name,
      authorCode: authors.code,
      createdAt: mediaItems.createdAt,
      updatedAt: mediaItems.updatedAt,
    })
    .from(mediaItems)
    .leftJoin(authors, eq(authors.id, mediaItems.createdByAuthorId))
    .where(eq(mediaItems.id, mediaItemId))
    .limit(1);

  return item
    ? {
        ...item,
        coverUrl: resolveCoverUrl(item.coverUrl),
        coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
      }
    : null;
}

export async function getAuthorMediaItemForView(authorId: number, mediaItemId: number) {
  const [item] = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      description: mediaItems.description,
      mediaType: mediaItems.mediaType,
      franchises: franchisesJsonSql(mediaItems.id, false),
      mediaCarrierId: mediaItems.mediaCarrierId,
      mediaCarrierCode: mediaCarriers.code,
      mediaCarrierName: mediaCarriers.name,
      releaseYear: mediaItems.releaseYear,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      publicationStatus: mediaItems.publicationStatus,
      adminNote: mediaItems.adminNote,
      averageScore: mediaItemAverageScoreSql,
      ratingsCount: mediaItemRatingsCountSql,
      currentAuthorScore: currentAuthorScoreSql(authorId),
      currentAuthorFirstExperiencedAt: currentAuthorFirstExperiencedAtSql(authorId),
      currentAuthorFirstExperiencedPrecision: currentAuthorFirstExperiencedPrecisionSql(authorId),
    })
    .from(mediaItems)
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(mediaItemRatingStats, eq(mediaItemRatingStats.mediaItemId, mediaItems.id))
    .where(and(eq(mediaItems.id, mediaItemId), eq(mediaItems.createdByAuthorId, authorId)))
    .limit(1);

  return item
    ? {
        ...withResolvedFranchises(item),
        coverUrl: resolveCoverUrl(item.coverUrl),
        coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
      }
    : null;
}

export async function updateAuthorMediaItem(input: Omit<AuthorMediaItemInput, "code"> & {
  mediaItemId: number;
}) {
  await db.transaction(async (tx) => {
    await lockClassificationMutations(tx);
    const mayManageFranchises = await authorCanManageFranchisesForExecutor(tx, input.authorId);
    if (!mayManageFranchises && input.franchiseIds.length) throw new Error("franchise-forbidden");
    const [updatedItem] = await tx
      .update(mediaItems)
      .set({
        title: input.title,
        originalTitle: input.originalTitle,
        description: input.description,
        mediaType: input.mediaType,
        mediaCarrierId: input.mediaCarrierId,
        releaseYear: input.releaseYear,
        coverUrl: input.coverUrl,
        coverThumbUrl: input.coverThumbUrl,
        coverSourceProvider: input.coverSource.provider,
        coverSourceExternalId: input.coverSource.externalId,
        coverSourcePageUrl: input.coverSource.pageUrl,
        coverAttribution: input.coverSource.attribution ?? null,
        coverImageType: persistedCoverImageType(input.mediaType, input.coverSource),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(mediaItems.id, input.mediaItemId),
          eq(mediaItems.createdByAuthorId, input.authorId),
          inArray(mediaItems.publicationStatus, ["private", "rejected"]),
        ),
      )
      .returning({ id: mediaItems.id });

    if (!updatedItem) {
      throw new Error("Media item is not editable");
    }

    if (mayManageFranchises) await setMediaItemFranchisesForExecutor(tx, input.mediaItemId, input.franchiseIds);
    if (input.aliases) {
      await setMediaItemTitleAliasesForExecutor(tx, input.mediaItemId, input.aliases);
    }
    await input.afterWrite?.(tx,input.mediaItemId);
  });
}

export async function updateAdminMediaItem(input: Omit<AuthorMediaItemInput, "authorId" | "code"> & {
  mediaItemId: number;
  authorId: number | null;
}) {
  return db.transaction(async (tx) => {
    await lockClassificationMutations(tx);
    const [item] = await tx
      .update(mediaItems)
      .set({
        title: input.title,
        originalTitle: input.originalTitle,
        description: input.description,
        mediaType: input.mediaType,
        mediaCarrierId: input.mediaCarrierId,
        releaseYear: input.releaseYear,
        coverUrl: input.coverUrl,
        coverThumbUrl: input.coverThumbUrl,
        coverSourceProvider: input.coverSource.provider,
        coverSourceExternalId: input.coverSource.externalId,
        coverSourcePageUrl: input.coverSource.pageUrl,
        coverAttribution: input.coverSource.attribution ?? null,
        coverImageType: persistedCoverImageType(input.mediaType, input.coverSource),
        createdByAuthorId: input.authorId,
        updatedAt: new Date(),
      })
      .where(eq(mediaItems.id, input.mediaItemId))
      .returning({
        id: mediaItems.id,
        code: mediaItems.code,
      });

    if (!item) {
      return null;
    }

    await setMediaItemFranchisesForExecutor(tx, input.mediaItemId, input.franchiseIds);
    if (input.aliases) {
      await setMediaItemTitleAliasesForExecutor(tx, input.mediaItemId, input.aliases);
    }
    await input.afterWrite?.(tx,input.mediaItemId);

    return item;
  });
}

export async function submitAuthorMediaItemForPublication(input: {
  authorId: number;
  mediaItemId: number;
  nextStatus: Extract<PublicationStatus, "submitted" | "published">;
}, transaction?: DbTransaction) {
  const now = new Date();
  return runInDomainEventTransaction(async (tx, appendEvent) => {
    await lockClassificationMutations(tx);
    const [item] = await tx.update(mediaItems)
    .set({
      publicationStatus: input.nextStatus,
      moderationRevision: input.nextStatus === "submitted"
        ? sql`${mediaItems.moderationRevision} + 1`
        : mediaItems.moderationRevision,
      submittedAt: input.nextStatus === "submitted" ? now : null,
      reviewedByAdminId: null,
      reviewedAt: null,
      adminNote: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(mediaItems.id, input.mediaItemId),
        eq(mediaItems.createdByAuthorId, input.authorId),
        inArray(mediaItems.publicationStatus, ["private", "rejected"]),
      ),
    )
    .returning({
      id: mediaItems.id,
      code: mediaItems.code,
      publicationStatus: mediaItems.publicationStatus,
      moderationRevision: mediaItems.moderationRevision,
    });

    if (item?.publicationStatus === "published") {
      await appendEvent({
        actorAuthorId: input.authorId,
        aggregateId: String(item.id),
        aggregateType: "media-item",
        payload: { mediaItemId: item.id },
        type: "media.published",
      });
    }

    if (item?.publicationStatus === "submitted") {
      await appendEvent({
        actorAuthorId: input.authorId,
        aggregateId: String(item.id),
        aggregateType: "media-item",
        payload: {
          authorId: input.authorId,
          mediaItemId: item.id,
          moderationRevision: item.moderationRevision,
        },
        type: "media.submitted",
      });
    }

    return item ?? null;
  }, undefined, transaction);
}

export async function withdrawAuthorMediaItemFromReview(input: {
  authorId: number;
  mediaItemId: number;
}) {
  const now = new Date();
  const [item] = await db
    .update(mediaItems)
    .set({
      publicationStatus: "private",
      submittedAt: null,
      reviewedByAdminId: null,
      reviewedAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(mediaItems.id, input.mediaItemId),
        eq(mediaItems.createdByAuthorId, input.authorId),
        eq(mediaItems.publicationStatus, "submitted"),
      ),
    )
    .returning({
      id: mediaItems.id,
      code: mediaItems.code,
      publicationStatus: mediaItems.publicationStatus,
    });

  return item ?? null;
}

export async function deleteAuthorDraftMediaItem(input: {
  authorId: number;
  mediaItemId: number;
}) {
  return db.transaction(async (tx) => {
    await lockClassificationMutations(tx);
    const [item] = await tx
      .select({
        id: mediaItems.id,
        code: mediaItems.code,
        coverUrl: mediaItems.coverUrl,
        coverThumbUrl: mediaItems.coverThumbUrl,
        coverImageType: mediaItems.coverImageType,
        publicationStatus: mediaItems.publicationStatus,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.id, input.mediaItemId),
          eq(mediaItems.createdByAuthorId, input.authorId),
          inArray(mediaItems.publicationStatus, ["private", "rejected"]),
        ),
      )
      .limit(1).for("update");

    if (!item) {
      return null;
    }

    await tx
      .delete(authorMediaExperiences)
      .where(eq(authorMediaExperiences.mediaItemId, input.mediaItemId));
    await tx.delete(ratings).where(eq(ratings.mediaItemId, input.mediaItemId));
    const partCovers = await tx.select({ coverUrl: titleParts.coverUrl, coverThumbUrl: titleParts.coverThumbUrl })
      .from(titleParts).where(eq(titleParts.mediaItemId, input.mediaItemId));
    await tx.delete(titleParts).where(eq(titleParts.mediaItemId, input.mediaItemId));
    await deleteEntitySnapshotLinks(tx,{entityType:"media-item",entityId:String(input.mediaItemId)});
    await tx.delete(mediaItems).where(eq(mediaItems.id, input.mediaItemId));

    return { ...item, partCovers };
  });
}

export async function getSubmittedAuthorMediaItemsForAdmin() {
  const items = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      aliases: mediaItemTitleAliasesSql(),
      description: mediaItems.description,
      mediaType: mediaItems.mediaType,
      franchises: franchisesJsonSql(mediaItems.id, false),
      releaseYear: mediaItems.releaseYear,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      submittedAt: mediaItems.submittedAt,
      updatedAt: mediaItems.updatedAt,
      authorId: authors.id,
      authorName: authors.name,
      authorCode: authors.code,
      hasRelationships: entryHasRelationshipsSql(),
      automoderationStatus: automoderationChecks.status,
      automoderationDecision: automoderationChecks.decision,
      automoderationReasonCodes: automoderationChecks.reasonCodes,
      automoderationMode: automoderationChecks.mode,
    })
    .from(mediaItems)
    .innerJoin(authors, eq(authors.id, mediaItems.createdByAuthorId))
    .leftJoin(automoderationChecks, and(
      eq(automoderationChecks.subjectType, "media-item"),
      eq(automoderationChecks.subjectKey, sql`${mediaItems.id}::text`),
      eq(automoderationChecks.subjectRevision, mediaItems.moderationRevision),
    ))
    .where(eq(mediaItems.publicationStatus, "submitted"))
    .orderBy(desc(mediaItems.submittedAt), desc(mediaItems.updatedAt));

  return items.map((item) => ({
    ...withResolvedFranchises(item),
    coverUrl: resolveCoverUrl(item.coverUrl),
    coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
  }));
}

export async function getSubmittedAuthorMediaItemsCountForAdmin() {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(mediaItems)
    .where(eq(mediaItems.publicationStatus, "submitted"));

  return result?.count ?? 0;
}

export async function getAdminMediaItemIdentityById(mediaItemId: number) {
  const [item] = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      releaseYear: mediaItems.releaseYear,
      aliases: mediaItemTitleAliasesSql(),
      mediaType: mediaItems.mediaType,
      franchises: franchisesJsonSql(mediaItems.id, false),
      createdByAuthorId: mediaItems.createdByAuthorId,
      publicationStatus: mediaItems.publicationStatus,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverSourceProvider: mediaItems.coverSourceProvider,
      coverSourceExternalId: mediaItems.coverSourceExternalId,
      coverSourcePageUrl: mediaItems.coverSourcePageUrl,
      coverAttribution: mediaItems.coverAttribution,
    })
    .from(mediaItems)
    .where(eq(mediaItems.id, mediaItemId))
    .limit(1);

  return item ? withResolvedFranchises(item) : null;
}

export async function reviewSubmittedAuthorMediaItem(input: {
  mediaItemId: number;
  adminUserId: number;
  decision: Extract<PublicationStatus, "published" | "rejected">;
}) {
  const now = new Date();
  return runInDomainEventTransaction(async (tx, appendEvent) => {
    await lockClassificationMutations(tx);
    const [item] = await tx.update(mediaItems)
    .set({
      publicationStatus: input.decision,
      reviewedByAdminId: input.adminUserId,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(mediaItems.id, input.mediaItemId),
        eq(mediaItems.publicationStatus, "submitted"),
      ),
    )
    .returning({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      createdByAuthorId: mediaItems.createdByAuthorId,
      publicationStatus: mediaItems.publicationStatus,
    });

  if (item) {
    await tx
      .update(franchises)
      .set({
        publicationStatus: input.decision,
        updatedAt: now,
      })
      .where(
        and(
          eq(franchises.publicationStatus, "submitted"),
          exists(
            tx
              .select({ id: mediaItemFranchises.franchiseId })
              .from(mediaItemFranchises)
              .innerJoin(mediaItems, eq(mediaItems.id, mediaItemFranchises.mediaItemId))
              .where(
                and(
                  eq(mediaItemFranchises.mediaItemId, item.id),
                  eq(mediaItemFranchises.franchiseId, franchises.id),
                  eq(franchises.createdByAuthorId, mediaItems.createdByAuthorId),
                ),
              ),
          ),
        ),
      );

    if (item.publicationStatus === "published") {
      await tx.delete(mediaItemProviderSnapshots)
        .where(eq(mediaItemProviderSnapshots.mediaItemId, item.id));
      await appendEvent({
        actorAuthorId: null,
        aggregateId: String(item.id),
        aggregateType: "media-item",
        payload: { mediaItemId: item.id },
        type: "media.published",
      });
      if (item.createdByAuthorId) {
        await appendEvent({
          actorAuthorId: null,
          aggregateId: String(item.id),
          aggregateType: "media-item",
          payload: { authorId: item.createdByAuthorId, mediaItemId: item.id },
          type: "media.approved",
        });
      }
    } else if (item.createdByAuthorId) {
      await appendEvent({
        actorAuthorId: null,
        aggregateId: String(item.id),
        aggregateType: "media-item",
        payload: { authorId: item.createdByAuthorId, mediaItemId: item.id },
        type: "media.rejected",
      });
    }
  }

  return item ?? null;
  });
}

export async function updateAdminMediaItemPublicationStatus(input: {
  mediaItemId: number;
  nextStatus: Extract<PublicationStatus, "private" | "published">;
}) {
  const now = new Date();
  return runInDomainEventTransaction(async (tx, appendEvent) => {
    await lockClassificationMutations(tx);
    const [previous] = await tx
      .select({ publicationStatus: mediaItems.publicationStatus })
      .from(mediaItems)
      .where(eq(mediaItems.id, input.mediaItemId))
      .limit(1)
      .for("update");
    if (input.nextStatus === "private") {
      const [reference] = await tx.execute<{ referenced: boolean }>(sql`select ${mediaItemHasEditorialReferenceSql(input.mediaItemId)} as referenced`);
      if (reference.referenced) throw new Error("collection-reference");
    }
    const [item] = await tx.update(mediaItems)
    .set({
      publicationStatus: input.nextStatus,
      submittedAt: null,
      reviewedAt: input.nextStatus === "published" ? now : null,
      reviewedByAdminId: null,
      adminNote: null,
      updatedAt: now,
    })
    .where(eq(mediaItems.id, input.mediaItemId))
    .returning({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      franchises: franchisesJsonSql(mediaItems.id, false),
      createdByAuthorId: mediaItems.createdByAuthorId,
      publicationStatus: mediaItems.publicationStatus,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverSourceProvider: mediaItems.coverSourceProvider,
      coverSourceExternalId: mediaItems.coverSourceExternalId,
      coverSourcePageUrl: mediaItems.coverSourcePageUrl,
      coverAttribution: mediaItems.coverAttribution,
    });

    if (item && previous?.publicationStatus !== "published" && item.publicationStatus === "published") {
      await appendEvent({
        actorAuthorId: null,
        aggregateId: String(item.id),
        aggregateType: "media-item",
        payload: { mediaItemId: item.id },
        type: "media.published",
      });
    }

    return item ? withResolvedFranchises(item) : null;
  });
}

export async function deleteAdminUnpublishedMediaItemWithRelatedData(mediaItemId: number) {
  return db.transaction(async (tx) => {
    await lockClassificationMutations(tx);
    const [item] = await tx
      .select({
        id: mediaItems.id,
        code: mediaItems.code,
        title: mediaItems.title,
        publicationStatus: mediaItems.publicationStatus,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.id, mediaItemId),
          ne(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
        ),
      )
      .limit(1)
      .for("update");

    if (!item) {
      return null;
    }

    const [reference] = await tx.execute<{ referenced: boolean }>(sql`select ${mediaItemHasEditorialReferenceSql(mediaItemId)} as referenced`);
    if (reference.referenced) throw new Error("collection-reference");

    await tx
      .delete(contributionMediaItems)
      .where(eq(contributionMediaItems.mediaItemId, mediaItemId));
    await tx.delete(contributions).where(eq(contributions.primaryMediaItemId, mediaItemId));
    await tx
      .delete(authorMediaExperiences)
      .where(eq(authorMediaExperiences.mediaItemId, mediaItemId));
    await tx.delete(ratings).where(eq(ratings.mediaItemId, mediaItemId));
    const partCovers = await tx.select({ coverUrl: titleParts.coverUrl, coverThumbUrl: titleParts.coverThumbUrl })
      .from(titleParts).where(eq(titleParts.mediaItemId, mediaItemId));
    await tx.delete(titleParts).where(eq(titleParts.mediaItemId, mediaItemId));
    await deleteEntitySnapshotLinks(tx,{entityType:"media-item",entityId:String(mediaItemId)});
    await tx.delete(mediaItems).where(eq(mediaItems.id, mediaItemId));

    return { ...item, partCovers };
  });
}

export async function canViewMediaItemCover(
  objectKey: string,
  accessibleMediaTypeCodes: readonly string[],
  currentAuthor?: { id: number; code: string },
  options?: { isAdmin?: boolean },
) {
  const coverKeyCondition = or(
    eq(mediaItems.coverUrl, objectKey),
    eq(mediaItems.coverThumbUrl, objectKey),
    exists(db.select({ id: titleParts.id }).from(titleParts).where(and(
      eq(titleParts.mediaItemId, mediaItems.id),
      or(eq(titleParts.coverUrl, objectKey), eq(titleParts.coverThumbUrl, objectKey)),
    ))),
  );

  if (options?.isAdmin) {
    const [adminItem] = await db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(coverKeyCondition)
      .limit(1);
    return Boolean(adminItem);
  }

  const authorOwnsCoverCondition = currentAuthor
    ? and(
        eq(mediaItems.createdByAuthorId, currentAuthor.id),
        exists(
          db
            .select({ id: authors.id })
            .from(authors)
            .where(
              and(
                eq(authors.id, currentAuthor.id),
                eq(authors.code, currentAuthor.code),
                isNull(authors.blockedAt),
              ),
            ),
        ),
      )
    : undefined;
  const publiclyVisibleCondition = and(
    publishedMediaItemCondition,
    eq(mediaTypes.isPubliclyAvailable, true),
  );
  const visibilityCondition = authorOwnsCoverCondition
    ? or(publiclyVisibleCondition, authorOwnsCoverCondition)
    : publiclyVisibleCondition;
  const [item] = await db
    .select({ id: mediaItems.id })
    .from(mediaItems)
    .innerJoin(mediaTypes, eq(mediaTypes.code, mediaItems.mediaType))
    .where(
      and(
        coverKeyCondition,
        getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleMediaTypeCodes),
        visibilityCondition,
      ),
    )
    .limit(1);

  return Boolean(item);
}

export async function getMediaItemIdentityByCode(
  code: string,
  accessibleMediaTypeCodes: readonly string[],
) {
  const [item] = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
    })
    .from(mediaItems)
    .innerJoin(mediaTypes, eq(mediaTypes.code, mediaItems.mediaType))
    .where(and(
      eq(mediaItems.code, code),
      publishedMediaItemCondition,
      eq(mediaTypes.isPubliclyAvailable, true),
      getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleMediaTypeCodes),
    ))
    .limit(1);

  return item ?? null;
}

export async function getPublicMediaItemMetadataByCode(
  code: string,
  accessibleMediaTypeCodes: readonly string[],
) {
  const [item] = await db
    .select({
      genres: publicMediaItemGenresJsonSql(),
      platforms: publicMediaItemPlatformsJsonSql(),
      hasUnifiedGenres: hasUnifiedGenresSql(),
      code: mediaItems.code,
      title: mediaItems.title,
      aliases: mediaItemTitleAliasesSql(),
      originalTitle: mediaItems.originalTitle,
      description: mediaItems.description,
      editorialSummary: mediaItemEditorialSummaries.summary,
      coverUrl: mediaItems.coverUrl,
      mediaType: mediaItems.mediaType,
      mediaTypeLabel: mediaTypes.name,
      metadataFacts: mediaMetadataFactsSql(),
      writerCreators: entryWriterCreatorsJsonSql(),
      entryCreators: entryCreatorsJsonSql(),
      releaseYear: mediaItems.releaseYear,
    })
    .from(mediaItems)
    .innerJoin(mediaTypes, eq(mediaTypes.code, mediaItems.mediaType))
    .leftJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, mediaItems.id))
    .leftJoin(mediaItemEditorialSummaries, eq(mediaItemEditorialSummaries.mediaItemId, mediaItems.id))
    .where(and(
      or(eq(mediaItems.code, code), eq(mediaItems.legacyImportCode, code)),
      publishedMediaItemCondition,
      eq(mediaTypes.isPubliclyAvailable, true),
      getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleMediaTypeCodes),
    ))
    .limit(1);

  return item
    ? {
        ...item,
        coverUrl: resolveCoverUrl(item.coverUrl),
      }
    : null;
}

export async function getMediaItemIdentityForAuthorRating(
  code: string,
  authorId: number,
  accessibleMediaTypeCodes: readonly string[],
) {
  const [item] = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      franchises: franchisesJsonSql(),
      mediaType: mediaItems.mediaType,
      releaseYear: mediaItems.releaseYear,
    })
    .from(mediaItems)
    .innerJoin(mediaTypes, eq(mediaTypes.code, mediaItems.mediaType))
    .where(
      and(
        or(eq(mediaItems.code, code), eq(mediaItems.legacyImportCode, code)),
        eq(mediaTypes.isPubliclyAvailable, true),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleMediaTypeCodes),
        or(publishedMediaItemCondition, eq(mediaItems.createdByAuthorId, authorId)),
      ),
    )
    .limit(1);

  return item ? withResolvedFranchises(item) : null;
}

export async function getMediaItemByCode(
  code: string,
  accessibleMediaTypeCodes: readonly string[],
  currentAuthorId?: number,
) {
  const [item] = await db
    .select({
      genres: publicMediaItemGenresJsonSql(),
      platforms: publicMediaItemPlatformsJsonSql(),
      hasUnifiedGenres: hasUnifiedGenresSql(),
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      aliases: mediaItemTitleAliasesSql(),
      description: mediaItems.description,
      editorialSummary: mediaItemEditorialSummaries.summary,
      mediaType: mediaItems.mediaType,
      franchises: franchisesJsonSql(mediaItems.id, currentAuthorId == null, currentAuthorId),
      franchiseLinkStatuses: franchiseLinkStatusesSql(),
      mediaCarrierCode: mediaCarriers.code,
      mediaCarrierName: mediaCarriers.name,
      releaseYear: mediaItems.releaseYear,
      metadataFacts: mediaMetadataFactsSql(),
      writerCreators: entryWriterCreatorsJsonSql(),
      entryCreators: entryCreatorsJsonSql(),
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverSourceProvider: mediaItems.coverSourceProvider,
      coverSourcePageUrl: mediaItems.coverSourcePageUrl,
      coverAttribution: mediaItems.coverAttribution,
      averageScore: mediaItemAverageScoreSql,
      ratingsCount: mediaItemRatingsCountSql,
      currentAuthorScore: currentAuthorScoreSql(currentAuthorId),
      currentAuthorStatus: currentAuthorStatusSql(currentAuthorId),
      currentAuthorRatedAt: currentAuthorRatedAtSql(currentAuthorId),
      currentAuthorFirstExperiencedAt: currentAuthorFirstExperiencedAtSql(currentAuthorId),
      currentAuthorFirstExperiencedPrecision: currentAuthorFirstExperiencedPrecisionSql(
        currentAuthorId,
      ),
    })
    .from(mediaItems)
    .innerJoin(mediaTypes, eq(mediaTypes.code, mediaItems.mediaType))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, mediaItems.id))
    .leftJoin(mediaItemEditorialSummaries, eq(mediaItemEditorialSummaries.mediaItemId, mediaItems.id))
    .leftJoin(mediaItemRatingStats, eq(mediaItemRatingStats.mediaItemId, mediaItems.id))
    .where(and(
      or(eq(mediaItems.code, code), eq(mediaItems.legacyImportCode, code)),
      publishedMediaItemCondition,
      eq(mediaTypes.isPubliclyAvailable, true),
      getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleMediaTypeCodes),
    ))
    .limit(1);

  return item
    ? {
        ...withResolvedFranchises(item),
        coverUrl: resolveCoverUrl(item.coverUrl),
        coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
      }
    : null;
}

export async function getSourceMediaCards(
  ids: number[],
  accessibleMediaTypeCodes: readonly string[],
  currentAuthorId?: number,
) {
  if (!ids.length) return [];
  const items = await db.select({
    id: mediaItems.id,
    code: mediaItems.code,
    title: mediaItems.title,
    originalTitle: mediaItems.originalTitle,
    aliases: mediaItemTitleAliasesSql(),
    mediaType: mediaItems.mediaType,
    releaseYear: mediaItems.releaseYear,
    coverUrl: mediaItems.coverUrl,
    coverThumbUrl: mediaItems.coverThumbUrl,
    coverImageType: mediaItems.coverImageType,
    mediaCarrierCode: mediaCarriers.code,
    averageScore: mediaItemAverageScoreSql,
    ratingsCount: mediaItemRatingsCountSql,
    currentAuthorScore: currentAuthorScoreSql(currentAuthorId),
    currentAuthorStatus: currentAuthorStatusSql(currentAuthorId),
    hasRating: sql<boolean>`${currentAuthorRatedAtSql(currentAuthorId)} is not null`,
    people: entryCreatorsJsonSql(mediaItems.id, true),
    writers: sql<EntryWriterCreatorLink[] | null>`
      case when ${mediaItems.mediaType} = 'book' then ${entryWriterCreatorsJsonSql(mediaItems.id, true)} end
    `,
    writerRoleName: sql<string | null>`(select name from creator_roles where code = 'writer')`,
  })
    .from(mediaItems)
    .innerJoin(mediaTypes, eq(mediaTypes.code, mediaItems.mediaType))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(mediaItemRatingStats, eq(mediaItemRatingStats.mediaItemId, mediaItems.id))
    .where(and(
      inArray(mediaItems.id, ids),
      publishedMediaItemCondition,
      eq(mediaTypes.isPubliclyAvailable, true),
      getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleMediaTypeCodes),
    ));

  return items.map(({ writers, writerRoleName, ...item }) => ({
    ...item,
    people: writers && writerRoleName ? [
      ...writers.map((writer) => ({ ...writer, roleCode: "writer", roleName: writerRoleName })),
      ...item.people.filter((person) => person.roleCode !== "writer"),
    ] : item.people,
    coverUrl: resolveCoverUrl(item.coverUrl),
    coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
  }));
}

export async function getOtherMediaItemsFromFranchises(
  franchiseIds: number[],
  currentMediaItemId: number,
  enabledMediaTypeCodes: readonly string[],
  currentAuthorId?: number,
  includeDescendants = false,
  excludedMediaItemIds: readonly number[] = [],
) {
  if (franchiseIds.length === 0) {
    return [];
  }

  const franchiseCondition = includeDescendants
    ? sql`${mediaItemFranchises.franchiseId} in (
        with recursive published_descendants as (
          select ${franchises.id}
          from ${franchises}
          where ${franchises.id} in ${franchiseIds}
            and ${franchises.publicationStatus} = ${PUBLISHED_PUBLICATION_STATUS}
          union all
          select child.id
          from ${franchises} child
          inner join published_descendants parent on child.parent_id = parent.id
          where child.publication_status = ${PUBLISHED_PUBLICATION_STATUS}
        )
        select id from published_descendants
      )`
    : inArray(mediaItemFranchises.franchiseId, franchiseIds);
  const items = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
      originalTitle: mediaItems.originalTitle,
      aliases: mediaItemTitleAliasesSql(),
      mediaType: mediaItems.mediaType,
      mediaCarrierCode: mediaCarriers.code,
      mediaCarrierName: mediaCarriers.name,
      releaseYear: mediaItems.releaseYear,
      coverUrl: mediaItems.coverUrl,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      averageScore: mediaItemAverageScoreSql,
      ratingsCount: mediaItemRatingsCountSql,
      currentAuthorScore: currentAuthorScoreSql(currentAuthorId),
    })
    .from(mediaItems)
    .innerJoin(mediaItemFranchises, eq(mediaItemFranchises.mediaItemId, mediaItems.id))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(mediaItemRatingStats, eq(mediaItemRatingStats.mediaItemId, mediaItems.id))
    .where(
      and(
        franchiseCondition,
        ne(mediaItems.id, currentMediaItemId),
        excludedMediaItemIds.length > 0
          ? not(inArray(mediaItems.id, [...excludedMediaItemIds]))
          : undefined,
        eq(mediaItemFranchises.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
        publishedMediaItemCondition,
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ),
    )
    .groupBy(
      mediaItems.id,
      mediaItems.code,
      mediaItems.title,
      mediaItems.originalTitle,
      mediaItems.mediaType,
      mediaCarriers.code,
      mediaCarriers.name,
      mediaItems.releaseYear,
      mediaItems.coverUrl,
      mediaItems.coverThumbUrl,
      mediaItemRatingStats.mediaItemId,
    )
    .orderBy(sql`random()`)
    .limit(RELATED_SERIES_ROW_LIMIT);

  return items.map((item) => ({
    ...item,
    coverUrl: resolveCoverUrl(item.coverUrl),
    coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
  }));
}

export async function getRelatedFranchiseSections(input: {
  franchises: RelatedFranchiseSource[];
  currentMediaItemId: number;
  enabledMediaTypeCodes: readonly string[];
  currentAuthorId?: number;
}) {
  const sectionSources = getRelatedFranchiseSectionSources(input.franchises);
  const relatedSections = [];
  const shownMediaItemIds = new Set<number>();

  for (const section of sectionSources) {
    const items = await getOtherMediaItemsFromFranchises(
      [section.franchise.id],
      input.currentMediaItemId,
      input.enabledMediaTypeCodes,
      input.currentAuthorId,
      section.includeDescendants,
      [...shownMediaItemIds],
    );

    items.forEach((item) => shownMediaItemIds.add(item.id));
    relatedSections.push({ franchise: section.franchise, items });
  }

  return relatedSections;
}

export async function getRelatedTagSections(input: {
  tags: readonly { id: number; code: string; title: string }[];
  currentMediaItemId: number;
  enabledMediaTypeCodes: readonly string[];
  currentAuthorId?: number;
}) {
  if (!input.tags.length || !input.enabledMediaTypeCodes.length) return [];
  type RelatedRow = Awaited<ReturnType<typeof getOtherMediaItemsFromFranchises>>[number] & { tagId: number };
  const rows = await db.execute<RelatedRow>(sql`
    select requested.tag_id::int as "tagId", related.*
    from unnest(array[${sql.join(input.tags.map(tag => sql`${tag.id}`), sql`, `)}]::integer[]) requested(tag_id)
    cross join lateral (
      select ${mediaItems.id} as id, ${mediaItems.code} as code, ${mediaItems.title} as title,
        ${mediaItems.originalTitle} as "originalTitle", ${mediaItemTitleAliasesSql()} as aliases,
        ${mediaItems.mediaType} as "mediaType", ${mediaCarriers.code} as "mediaCarrierCode",
        ${mediaCarriers.name} as "mediaCarrierName", ${mediaItems.releaseYear} as "releaseYear",
        ${mediaItems.coverUrl} as "coverUrl", ${mediaItems.coverThumbUrl} as "coverThumbUrl", ${mediaItems.coverImageType} as "coverImageType",
        ${mediaItemAverageScoreSql} as "averageScore", ${mediaItemRatingsCountSql} as "ratingsCount",
        ${currentAuthorScoreSql(input.currentAuthorId)} as "currentAuthorScore"
      from ${mediaItems}
      left join ${mediaCarriers} on ${mediaCarriers.id}=${mediaItems.mediaCarrierId}
      left join ${mediaItemRatingStats} on ${mediaItemRatingStats.mediaItemId}=${mediaItems.id}
      where ${mediaItems.id} in (${publicTagMediaItemIdsSql(sql`requested.tag_id::int`)})
        and ${mediaItems.id}<>${input.currentMediaItemId}
        and ${publishedMediaItemCondition}
        and ${getMediaTypeCodeFilterSql(mediaItems.mediaType, input.enabledMediaTypeCodes)}
      order by random() limit ${RELATED_SERIES_ROW_LIMIT}
    ) related`);
  const grouped = new Map<number, RelatedRow[]>();
  for (const row of rows) {
    const items = grouped.get(row.tagId) ?? [];
    items.push({ ...row, coverUrl: resolveCoverUrl(row.coverUrl), coverThumbUrl: resolveCoverUrl(row.coverThumbUrl) });
    grouped.set(row.tagId, items);
  }
  return input.tags.map(tag => ({ tag, items: grouped.get(tag.id) ?? [] }));
}
