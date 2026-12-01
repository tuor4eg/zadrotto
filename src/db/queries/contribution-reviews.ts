import { mediaMetadataFactsSql } from "@/db/queries/book-metadata";
import { isTitlePartReviewable } from "@/lib/media/title-parts";
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";

import { reviewAuthorScoreSql } from "@/db/queries/review-author-score";
import { db } from "@/db";
import { mediaItemDisplayAliasesSql } from "@/db/queries/media-item-display-titles";
import { searchPublishedMediaItems } from "@/db/queries/inline-mention-media-items";
import { getMediaTypeCodeFilterSql } from "@/db/queries/media-types";
import {
  currentUserReviewReactionExistsSql,
  reviewReactionCountSql,
} from "@/db/queries/review-reactions";
import { containsNormalizedSearchSql } from "@/db/search";
import {
  authors,
  contributionMediaItems,
  contributionReviews,
  contributions,
  mediaCarriers,
  mediaItemMetadata,
  mediaItems,
  ratings,
  titleParts,
} from "@/db/schema";
import {
  isAuthorEditableContributionStatus,
  PUBLISHED_CONTRIBUTION_STATUS,
  type ContributionStatus,
} from "@/lib/contributions/model";
import { PUBLISHED_PUBLICATION_STATUS } from "@/lib/media/publication-status";
import { normalizeSearchText } from "@/lib/search/normalize";
import { isLegacyReviewFormatConversion, reviewBodyToPlainText, type ReviewBodyFormat } from "@/lib/reviews/body";
import { resolveCoverUrl } from "@/lib/services/minio";
import type { ReviewReactionCounts, ReviewReactionSummary } from "@/lib/reviews/reactions";
import { runInDomainEventTransaction } from "@/db/transaction";
import { clampPage, getOffset, getTotalPages } from "@/lib/common/pagination";

function reviewPartLabelSql(preferSeasonNumber = false) {
  return sql<string | null>`(select case when p.type = 'season' and p.number = 0 then 'Спецвыпуски'
    when p.type = 'season' and ${preferSeasonNumber} then 'Сезон ' || p.number
    else coalesce(nullif(p.name, ''), case
    when p.type = 'season' then 'Сезон ' || p.number
    when p.type = 'volume' then 'Том ' || p.number
    when p.type = 'issue' then 'Выпуск ' || p.number
    else 'Часть ' || p.number end) end from title_parts p where p.id = ${contributions.partId})`;
}

export async function getSubmittedContributionReviewCountForAdmin() {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(contributions)
    .where(and(eq(contributions.type, "review"), eq(contributions.status, "submitted")));

  return result?.count ?? 0;
}

export async function getPublishedReviewsForMediaItem(mediaItemId: number) {
  const rows = await db
    .select({
      id: contributions.id,
      authorId: authors.id,
      authorName: authors.name,
      authorCode: authors.code,
      authorAvatarObjectKey: authors.avatarObjectKey,
      authorScore: reviewAuthorScoreSql(),
      partId: contributions.partId,
      partLabel: reviewPartLabelSql(),
      title: contributionReviews.title,
      body: contributionReviews.body,
      bodyFormat: contributionReviews.bodyFormat,
      publishedAt: contributions.reviewedAt,
      updatedAt: contributions.updatedAt,
    })
    .from(contributionMediaItems)
    .innerJoin(contributions, eq(contributions.id, contributionMediaItems.contributionId))
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .leftJoin(
      ratings,
      and(
        eq(ratings.authorId, contributions.authorId),
        eq(ratings.mediaItemId, contributionMediaItems.mediaItemId),
        sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`,
      ),
    )
    .where(
      and(
        eq(contributionMediaItems.mediaItemId, mediaItemId),
        eq(contributions.type, "review"),
        eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
      ),
    )
    .orderBy(desc(contributions.reviewedAt), desc(contributions.updatedAt), desc(contributions.id));

  return rows.map((review) => ({
    ...review,
    bodyPlainText: reviewBodyToPlainText(review.body, review.bodyFormat),
  }));
}

export async function getPublishedReviewById(
  reviewId: number,
  accessibleMediaTypeCodes: readonly string[],
  currentUserId: number | null = null,
) {
  if (accessibleMediaTypeCodes.length === 0) return null;

  const [review] = await db
    .select({
      id: contributions.id,
      authorId: authors.id,
      authorName: authors.name,
      authorCode: authors.code,
      authorAvatarObjectKey: authors.avatarObjectKey,
      authorScore: reviewAuthorScoreSql(),
      partId: contributions.partId,
      partLabel: reviewPartLabelSql(),
      title: contributionReviews.title,
      body: contributionReviews.body,
      bodyFormat: contributionReviews.bodyFormat,
      publishedAt: contributions.reviewedAt,
      updatedAt: contributions.updatedAt,
      mediaItemId: mediaItems.id,
      mediaItemCode: mediaItems.code,
      mediaItemTitle: mediaItems.title,
      mediaItemAliases: mediaItemDisplayAliasesSql(),
      mediaItemOriginalTitle: mediaItems.originalTitle,
      mediaItemMediaType: mediaItems.mediaType,
      mediaItemReleaseYear: mediaItems.releaseYear,
      mediaItemCarrierCode: mediaCarriers.code,
      mediaItemMetadataFacts: mediaMetadataFactsSql(),
      likeCount: reviewReactionCountSql(contributions.id, "like"),
      likedByCurrentUser: currentUserReviewReactionExistsSql(
        contributions.id,
        currentUserId,
        "like",
      ),
    })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, mediaItems.id))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .leftJoin(
      ratings,
      and(eq(ratings.authorId, contributions.authorId), eq(ratings.mediaItemId, mediaItems.id), sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`),
    )
    .where(and(
      eq(contributions.id, reviewId),
      eq(contributions.type, "review"),
      eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
      eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
      inArray(mediaItems.mediaType, [...accessibleMediaTypeCodes]),
    ))
    .limit(1);

  if (!review) return null;

  const { likeCount, likedByCurrentUser, ...reviewDetails } = review;
  const reactions: ReviewReactionSummary = {
    like: {
      count: likeCount,
      reactedByCurrentUser: likedByCurrentUser,
    },
  };

  return { ...reviewDetails, reactions };
}

const publishedReviewCardSelection = {
  id: contributions.id,
  authorId: authors.id,
  authorName: authors.name,
  authorCode: authors.code,
  authorAvatarObjectKey: authors.avatarObjectKey,
  authorScore: reviewAuthorScoreSql(),
      partId: contributions.partId,
      partLabel: reviewPartLabelSql(),
  title: contributionReviews.title,
  body: contributionReviews.body,
  bodyFormat: contributionReviews.bodyFormat,
  mediaItemTitle: mediaItems.title,
  mediaItemAliases: mediaItemDisplayAliasesSql(),
  mediaItemOriginalTitle: mediaItems.originalTitle,
  mediaType: mediaItems.mediaType,
  mediaItemCarrierCode: mediaCarriers.code,
  mediaItemReleaseYear: mediaItems.releaseYear,
  coverThumbUrl: mediaItems.coverThumbUrl,
  coverImageType: mediaItems.coverImageType,
  coverUrl: mediaItems.coverUrl,
  publishedAt: contributions.reviewedAt,
  updatedAt: contributions.updatedAt,
};

function mapPublishedReviewCards<
  T extends { body: string; bodyFormat: ReviewBodyFormat; coverThumbUrl: string | null; coverUrl: string | null },
>(rows: T[]) {
  return rows.map((review) => ({
    ...review,
    bodyPlainText: reviewBodyToPlainText(review.body, review.bodyFormat),
    coverThumbUrl: resolveCoverUrl(review.coverThumbUrl),
    coverUrl: resolveCoverUrl(review.coverUrl),
  }));
}

export async function getOtherPublishedReviewCardsForMediaItem(input: {
  excludeReviewId: number;
  limit?: number;
  mediaItemId: number;
}) {
  const limit = Math.max(0, input.limit ?? 8);
  if (limit === 0) return [];

  const rows = await db
    .select(publishedReviewCardSelection)
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(
      ratings,
      and(eq(ratings.authorId, contributions.authorId), eq(ratings.mediaItemId, mediaItems.id), sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`),
    )
    .where(and(
      eq(contributions.primaryMediaItemId, input.mediaItemId),
      ne(contributions.id, input.excludeReviewId),
      eq(contributions.type, "review"),
      eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
      eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
    ))
    .orderBy(sql`random()`)
    .limit(limit);

  return mapPublishedReviewCards(rows);
}

export async function getOtherPublishedReviewCardsByAuthor(input: {
  accessibleMediaTypeCodes: readonly string[];
  authorId: number;
  excludeReviewId: number;
  limit?: number;
}) {
  const limit = Math.max(0, input.limit ?? 8);
  if (input.accessibleMediaTypeCodes.length === 0 || limit === 0) return [];

  const rows = await db
    .select(publishedReviewCardSelection)
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(
      ratings,
      and(eq(ratings.authorId, contributions.authorId), eq(ratings.mediaItemId, mediaItems.id), sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`),
    )
    .where(and(
      eq(contributions.authorId, input.authorId),
      ne(contributions.id, input.excludeReviewId),
      eq(contributions.type, "review"),
      eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
      eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
      inArray(mediaItems.mediaType, [...input.accessibleMediaTypeCodes]),
    ))
    .orderBy(sql`random()`)
    .limit(limit);

  return mapPublishedReviewCards(rows);
}

export async function getLatestPublishedReviewCard(accessibleMediaTypeCodes: readonly string[]) {
  if (accessibleMediaTypeCodes.length === 0) {
    return null;
  }

  const [review] = await db
    .select({
      authorName: authors.name,
      authorScore: reviewAuthorScoreSql(),
      partId: contributions.partId,
      partLabel: reviewPartLabelSql(true),
      body: contributionReviews.body,
      bodyFormat: contributionReviews.bodyFormat,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverUrl: mediaItems.coverUrl,
      id: contributions.id,
      mediaItemCode: mediaItems.code,
      mediaItemTitle: mediaItems.title,
      mediaItemAliases: mediaItemDisplayAliasesSql(),
      mediaItemOriginalTitle: mediaItems.originalTitle,
      mediaType: mediaItems.mediaType,
      releaseYear: mediaItems.releaseYear,
    })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .leftJoin(
      ratings,
      and(eq(ratings.authorId, contributions.authorId), eq(ratings.mediaItemId, mediaItems.id), sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`),
    )
    .where(and(
      eq(contributions.type, "review"),
      eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
      eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
      inArray(mediaItems.mediaType, [...accessibleMediaTypeCodes]),
    ))
    .orderBy(desc(contributions.createdAt), desc(contributions.id))
    .limit(1);

  if (!review) {
    return null;
  }

  const bodyPlainText = reviewBodyToPlainText(review.body, review.bodyFormat);
  const normalizedBody = bodyPlainText.replace(/\s+/g, " ").trim();

  return {
    ...review,
    bodyPlainText,
    excerpt: normalizedBody,
    coverThumbUrl: resolveCoverUrl(review.coverThumbUrl),
    coverUrl: resolveCoverUrl(review.coverUrl),
  };
}

export type PublishedReviewsCatalogFilters = {
  authorId: number | null
  enabledMediaTypeCodes: readonly string[]
  mediaType: string | "all"
  page: number
  pageSize: number
  preset: "all" | "fresh" | "high" | "long" | "short"
  scoreFilter: "all" | "10" | "9" | "8" | "7" | "6" | "low" | "none"
  searchQuery: string
}

function buildPublishedReviewsCatalogConditions(filters: PublishedReviewsCatalogFilters) {
  const conditions = [
    eq(contributions.type, "review"),
    eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
    eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
    getMediaTypeCodeFilterSql(mediaItems.mediaType, filters.enabledMediaTypeCodes),
  ]

  if (filters.mediaType !== "all") {
    conditions.push(eq(mediaItems.mediaType, filters.mediaType))
  }

  if (filters.authorId) {
    conditions.push(eq(contributions.authorId, filters.authorId))
  }

  const normalizedQuery = normalizeSearchText(filters.searchQuery)
  if (normalizedQuery) {
    conditions.push(containsNormalizedSearchSql(mediaItems.title, normalizedQuery))
  }

  if (filters.scoreFilter === "none") {
    conditions.push(isNull(reviewAuthorScoreSql()))
  } else if (filters.scoreFilter === "low") {
    conditions.push(lte(reviewAuthorScoreSql(), 50))
  } else if (filters.scoreFilter !== "all") {
    conditions.push(eq(reviewAuthorScoreSql(), Number(filters.scoreFilter) * 10))
  }

  if (filters.preset === "fresh") {
    conditions.push(sql`${contributions.reviewedAt} >= now() - interval '30 days'`)
  } else if (filters.preset === "high") {
    conditions.push(gte(reviewAuthorScoreSql(), 80))
  } else if (filters.preset === "long") {
    conditions.push(sql`coalesce(${contributionReviews.bodyTextLength}, char_length(${contributionReviews.body})) >= 2000`)
  } else if (filters.preset === "short") {
    conditions.push(sql`coalesce(${contributionReviews.bodyTextLength}, char_length(${contributionReviews.body})) <= 500`)
  }

  return and(...conditions)
}

export async function getPublishedReviewsCatalog(filters: PublishedReviewsCatalogFilters) {
  if (filters.enabledMediaTypeCodes.length === 0) {
    return {
      items: [],
      page: 1,
      pageSize: filters.pageSize,
      totalCount: 0,
      totalPages: 1,
    }
  }

  const whereCondition = buildPublishedReviewsCatalogConditions(filters)
  const fromCatalog = () =>
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(contributions)
      .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
      .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
      .innerJoin(authors, eq(authors.id, contributions.authorId))
      .leftJoin(
        ratings,
        and(eq(ratings.authorId, contributions.authorId), eq(ratings.mediaItemId, mediaItems.id), sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`),
      )
      .where(whereCondition)

  const [countRow] = await fromCatalog()
  const totalCount = countRow?.count ?? 0
  const totalPages = getTotalPages(totalCount, filters.pageSize)
  const page = clampPage(filters.page, totalPages)

  const items = await db
    .select({
      id: contributions.id,
      authorId: authors.id,
      authorName: authors.name,
      authorCode: authors.code,
      authorAvatarObjectKey: authors.avatarObjectKey,
      authorScore: reviewAuthorScoreSql(),
      partId: contributions.partId,
      partLabel: reviewPartLabelSql(),
      title: contributionReviews.title,
      publishedAt: contributions.reviewedAt,
      updatedAt: contributions.updatedAt,
      likeCount: reviewReactionCountSql(contributions.id, "like"),
      mediaItemCode: mediaItems.code,
      mediaItemTitle: mediaItems.title,
      mediaItemAliases: mediaItemDisplayAliasesSql(),
      mediaItemOriginalTitle: mediaItems.originalTitle,
      mediaType: mediaItems.mediaType,
      mediaItemReleaseYear: mediaItems.releaseYear,
      mediaItemCarrierCode: mediaCarriers.code,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverUrl: mediaItems.coverUrl,
    })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .leftJoin(
      ratings,
      and(eq(ratings.authorId, contributions.authorId), eq(ratings.mediaItemId, mediaItems.id), sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`),
    )
    .where(whereCondition)
    .orderBy(desc(contributions.createdAt), desc(contributions.id))
    .limit(filters.pageSize)
    .offset(getOffset(page, filters.pageSize))

  return {
    items: items.map(({ likeCount, ...item }) => ({
      ...item,
      reactionCounts: { like: likeCount } satisfies ReviewReactionCounts,
      coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
      coverUrl: resolveCoverUrl(item.coverUrl),
    })),
    page,
    pageSize: filters.pageSize,
    totalCount,
    totalPages,
  }
}

export async function getPublishedReviewCatalogAuthors(
  enabledMediaTypeCodes: readonly string[],
) {
  if (enabledMediaTypeCodes.length === 0) {
    return []
  }

  return db
    .selectDistinct({
      id: authors.id,
      name: authors.name,
    })
    .from(contributions)
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .where(
      and(
        eq(contributions.type, "review"),
        eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
        eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ),
    )
    .orderBy(asc(authors.name))
}

export async function getPublishedReviewMediaTypeCodes(
  enabledMediaTypeCodes: readonly string[],
) {
  if (enabledMediaTypeCodes.length === 0) {
    return [] as string[]
  }

  const rows = await db
    .selectDistinct({ mediaType: mediaItems.mediaType })
    .from(contributions)
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .where(
      and(
        eq(contributions.type, "review"),
        eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
        eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ),
    )
    .orderBy(asc(mediaItems.mediaType))

  return rows.map((row) => row.mediaType)
}

export async function getLatestPublishedReviewCards(
  accessibleMediaTypeCodes: readonly string[],
  limit = 3,
) {
  if (accessibleMediaTypeCodes.length === 0 || limit <= 0) {
    return []
  }

  const rows = await db
    .select({
      id: contributions.id,
      authorId: authors.id,
      authorName: authors.name,
      authorCode: authors.code,
      authorAvatarObjectKey: authors.avatarObjectKey,
      authorScore: reviewAuthorScoreSql(),
      partId: contributions.partId,
      partLabel: reviewPartLabelSql(),
      title: contributionReviews.title,
      body: contributionReviews.body,
      bodyFormat: contributionReviews.bodyFormat,
      mediaItemTitle: mediaItems.title,
      mediaItemAliases: mediaItemDisplayAliasesSql(),
      mediaItemOriginalTitle: mediaItems.originalTitle,
      mediaType: mediaItems.mediaType,
      mediaItemCarrierCode: mediaCarriers.code,
      mediaItemReleaseYear: mediaItems.releaseYear,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverUrl: mediaItems.coverUrl,
      publishedAt: contributions.reviewedAt,
      updatedAt: contributions.updatedAt,
    })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(
      ratings,
      and(eq(ratings.authorId, contributions.authorId), eq(ratings.mediaItemId, mediaItems.id), sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`),
    )
    .where(
      and(
        eq(contributions.type, "review"),
        eq(contributions.status, PUBLISHED_CONTRIBUTION_STATUS),
        eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
        inArray(mediaItems.mediaType, [...accessibleMediaTypeCodes]),
      ),
    )
    .orderBy(desc(contributions.createdAt), desc(contributions.id))
    .limit(limit)

  return rows.map((review) => ({
    ...review,
    bodyPlainText: reviewBodyToPlainText(review.body, review.bodyFormat),
    coverThumbUrl: resolveCoverUrl(review.coverThumbUrl),
    coverUrl: resolveCoverUrl(review.coverUrl),
  }))
}

export type MyReviewsCatalogStatusFilter = ContributionStatus | "all"

export type MyReviewsCatalogFilters = {
  authorId: number
  enabledMediaTypeCodes: readonly string[]
  mediaType: string | "all"
  page: number
  pageSize: number
  status: MyReviewsCatalogStatusFilter
}

export async function getMyReviewStatusCounts(
  authorId: number,
  enabledMediaTypeCodes: readonly string[],
) {
  if (enabledMediaTypeCodes.length === 0) {
    return {
      all: 0,
      draft: 0,
      submitted: 0,
      published: 0,
      rejected: 0,
      hidden: 0,
    }
  }

  const rows = await db
    .select({
      status: contributions.status,
      reviewsCount: sql<number>`count(${contributions.id})::int`,
    })
    .from(contributions)
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .where(
      and(
        eq(contributions.authorId, authorId),
        eq(contributions.type, "review"),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ),
    )
    .groupBy(contributions.status)

  const counts = {
    all: 0,
    draft: 0,
    submitted: 0,
    published: 0,
    rejected: 0,
    hidden: 0,
  }

  for (const row of rows) {
    const status = row.status as ContributionStatus
    counts[status] = row.reviewsCount
    counts.all += row.reviewsCount
  }

  return counts
}

export async function getMyReviewMediaTypeCodes(
  authorId: number,
  enabledMediaTypeCodes: readonly string[],
) {
  if (enabledMediaTypeCodes.length === 0) {
    return [] as string[]
  }

  const rows = await db
    .selectDistinct({ mediaType: mediaItems.mediaType })
    .from(contributions)
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .where(
      and(
        eq(contributions.authorId, authorId),
        eq(contributions.type, "review"),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ),
    )
    .orderBy(asc(mediaItems.mediaType))

  return rows.map((row) => row.mediaType)
}

export async function getMyReviewsCatalog(filters: MyReviewsCatalogFilters) {
  if (filters.enabledMediaTypeCodes.length === 0) {
    return {
      items: [],
      page: 1,
      pageSize: filters.pageSize,
      totalCount: 0,
      totalPages: 1,
    }
  }

  const conditions = [
    eq(contributions.authorId, filters.authorId),
    eq(contributions.type, "review"),
    getMediaTypeCodeFilterSql(mediaItems.mediaType, filters.enabledMediaTypeCodes),
  ]

  if (filters.status !== "all") {
    conditions.push(eq(contributions.status, filters.status))
  }

  if (filters.mediaType !== "all") {
    conditions.push(eq(mediaItems.mediaType, filters.mediaType))
  }

  const whereCondition = and(...conditions)

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .where(whereCondition)

  const totalCount = countRow?.count ?? 0
  const totalPages = getTotalPages(totalCount, filters.pageSize)
  const page = clampPage(filters.page, totalPages)

  const items = await db
    .select({
      id: contributions.id,
      status: contributions.status,
      adminNote: contributions.adminNote,
      authorScore: reviewAuthorScoreSql(),
      partId: contributions.partId,
      partLabel: reviewPartLabelSql(),
      title: contributionReviews.title,
      publishedAt: contributions.reviewedAt,
      updatedAt: contributions.updatedAt,
      mediaItemCode: mediaItems.code,
      mediaItemTitle: mediaItems.title,
      mediaItemAliases: mediaItemDisplayAliasesSql(),
      mediaItemOriginalTitle: mediaItems.originalTitle,
      mediaType: mediaItems.mediaType,
      mediaItemReleaseYear: mediaItems.releaseYear,
      mediaItemCarrierCode: mediaCarriers.code,
      coverThumbUrl: mediaItems.coverThumbUrl,
      coverImageType: mediaItems.coverImageType,
      coverUrl: mediaItems.coverUrl,
    })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .leftJoin(
      ratings,
      and(eq(ratings.authorId, contributions.authorId), eq(ratings.mediaItemId, mediaItems.id), sql`${ratings.partId} IS NOT DISTINCT FROM ${contributions.partId}`),
    )
    .where(whereCondition)
    .orderBy(desc(contributions.updatedAt), desc(contributions.id))
    .limit(filters.pageSize)
    .offset(getOffset(page, filters.pageSize))

  return {
    items: items.map((item) => ({
      ...item,
      coverThumbUrl: resolveCoverUrl(item.coverThumbUrl),
      coverUrl: resolveCoverUrl(item.coverUrl),
    })),
    page,
    pageSize: filters.pageSize,
    totalCount,
    totalPages,
  }
}

export async function getAuthorReviewSummary(
  authorId: number,
  enabledMediaTypeCodes: readonly string[],
) {
  const [statusCounts, latestReviews] = await Promise.all([
    db
      .select({
        status: contributions.status,
        reviewsCount: sql<number>`count(${contributions.id})::int`,
      })
      .from(contributions)
      .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
      .where(and(
        eq(contributions.authorId, authorId),
        eq(contributions.type, "review"),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ))
      .groupBy(contributions.status),
    db
      .select({
        id: contributions.id,
        status: contributions.status,
        updatedAt: contributions.updatedAt,
        mediaItemId: mediaItems.id,
        mediaItemCode: mediaItems.code,
        mediaItemTitle: mediaItems.title,
        reviewTitle: contributionReviews.title,
        partId: contributions.partId,
        partLabel: reviewPartLabelSql(),
      })
      .from(contributions)
      .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
      .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
      .where(and(
        eq(contributions.authorId, authorId),
        eq(contributions.type, "review"),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, enabledMediaTypeCodes),
      ))
      .orderBy(desc(contributions.updatedAt), desc(contributions.id))
      .limit(5),
  ]);

  const reviewsCount = statusCounts.reduce((total, item) => total + item.reviewsCount, 0);

  return {
    reviewsCount,
    statusCounts,
    latestReviews,
  };
}

export async function getAuthorReviewForEdit(
  authorId: number,
  contributionId: number,
  accessibleMediaTypeCodes: readonly string[],
) {
  const [review] = await db
    .select({
      id: contributions.id,
      status: contributions.status,
      adminNote: contributions.adminNote,
      mediaItemId: mediaItems.id,
      mediaItemCode: mediaItems.code,
      mediaItemTitle: mediaItems.title,
      partId: contributions.partId,
      partLabel: reviewPartLabelSql(),
      title: contributionReviews.title,
      body: contributionReviews.body,
      bodyFormat: contributionReviews.bodyFormat,
    })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .where(
      and(
        eq(contributions.id, contributionId),
        eq(contributions.authorId, authorId),
        eq(contributions.type, "review"),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleMediaTypeCodes),
      ),
    )
    .limit(1);

  return review ?? null;
}

export async function getAuthorReviewForMediaItem(authorId: number, mediaItemId: number, partId: number | null = null) {
  const [review] = await db
    .select({
      id: contributions.id,
      status: contributions.status,
    })
    .from(contributions)
    .where(
      and(
        eq(contributions.authorId, authorId),
        eq(contributions.primaryMediaItemId, mediaItemId),
        eq(contributions.type, "review"),
        sql`${contributions.partId} IS NOT DISTINCT FROM ${partId}`,
      ),
    )
    .limit(1);

  return review ?? null;
}

export async function searchPublishedMediaItemsForReview(
  query: string,
  enabledMediaTypeCodes: readonly string[],
  options?: { authorId?: number },
) {
  return searchPublishedMediaItems({
    query,
    accessibleMediaTypeCodes: enabledMediaTypeCodes,
    authorId: options?.authorId,
    limit: 30,
  })
}

export async function getPublishedMediaItemForReview(
  mediaItemId: number,
  accessibleMediaTypeCodes: readonly string[],
) {
  const [item] = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      title: mediaItems.title,
    })
    .from(mediaItems)
    .where(
      and(
        eq(mediaItems.id, mediaItemId),
        eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
        getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleMediaTypeCodes),
      ),
    )
    .limit(1);

  return item ?? null;
}

export async function upsertAuthorReview(input: {
  authorId: number;
  contributionId?: number | null;
  partId?: number | null;
  mediaItemId: number;
  title: string;
  body: string;
  bodyFormat?: ReviewBodyFormat;
  status: Extract<ContributionStatus, "draft" | "published" | "submitted">;
}) {
  const bodyFormat = input.bodyFormat ?? "plain";
  const bodyTextLength = reviewBodyToPlainText(input.body, bodyFormat).length;
  const now = new Date();
  const submittedAt = input.status === "submitted" ? now : null;
  const reviewedAt = input.status === "published" ? now : null;

  return runInDomainEventTransaction(async (tx, appendEvent) => {
    const partId = input.partId ?? null;
    // Serialize scope changes and creation for this author/record, including swaps.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`review:${input.authorId}:${input.mediaItemId}`}, 0))`);
    if (partId !== null) {
      const [part] = await tx.select({ id: titleParts.id, type: titleParts.type, number: titleParts.number }).from(titleParts)
        .where(and(eq(titleParts.id, partId), eq(titleParts.mediaItemId, input.mediaItemId))).limit(1);
      if (!part || !isTitlePartReviewable(part)) return { ok: false as const, reason: "not-found" as const };
    }
    const existingReview = input.contributionId
      ? await tx
          .select({
            id: contributions.id,
            status: contributions.status,
            mediaItemId: contributions.primaryMediaItemId,
            partId: contributions.partId,
          })
          .from(contributions)
          .where(
            and(
              eq(contributions.id, input.contributionId),
              eq(contributions.authorId, input.authorId),
              eq(contributions.type, "review"),
            ),
          )
          .limit(1)
          .for("update")
      : await tx
          .select({
            id: contributions.id,
            status: contributions.status,
            mediaItemId: contributions.primaryMediaItemId,
            partId: contributions.partId,
          })
          .from(contributions)
          .where(
            and(
              eq(contributions.authorId, input.authorId),
              eq(contributions.primaryMediaItemId, input.mediaItemId),
              sql`${contributions.partId} IS NOT DISTINCT FROM ${partId}`,
              eq(contributions.type, "review"),
            ),
          )
          .limit(1)
          .for("update");
    const existing = existingReview[0];
    if (input.contributionId && !existing) return { ok: false as const, reason: "not-found" as const };

    if (existing && !isAuthorEditableContributionStatus(existing.status)) {
      return { ok: false as const, reason: "locked" as const };
    }

    if (existing && (existing.mediaItemId !== input.mediaItemId)) {
      return { ok: false as const, reason: "not-found" as const };
    }

    if (existing && existing.partId !== partId) {
      const [occupied] = await tx.select({ id: contributions.id }).from(contributions)
        .where(and(eq(contributions.authorId, input.authorId),
          eq(contributions.primaryMediaItemId, input.mediaItemId),
          eq(contributions.type, "review"),
          sql`${contributions.partId} IS NOT DISTINCT FROM ${partId}`,
          ne(contributions.id, existing.id))).limit(1);
      if (occupied) return { ok: false as const, reason: "scope-conflict" as const };
      const [text] = await tx.select({ title: contributionReviews.title, body: contributionReviews.body, bodyFormat: contributionReviews.bodyFormat })
        .from(contributionReviews).where(eq(contributionReviews.contributionId, existing.id)).limit(1);
      const sameBody = text && ((text.body === input.body && text.bodyFormat === bodyFormat)
        || (text.bodyFormat === "plain" && bodyFormat === "markdown" && isLegacyReviewFormatConversion(text.body, input.body)));
      if (text?.title === input.title && sameBody) {
        // A scope correction keeps publication/moderation state and history intact.
        await tx.update(contributions).set({ partId, updatedAt: now }).where(eq(contributions.id, existing.id));
        await tx.update(contributionReviews).set({ body: input.body, bodyFormat, bodyTextLength })
          .where(eq(contributionReviews.contributionId, existing.id));
        return { ok: true as const, id: existing.id };
      }
    }

    if (existing) {
      await tx
        .update(contributions)
        .set({
          partId,
          status: input.status,
          submittedAt,
          reviewedByAdminId: null,
          reviewedAt,
          adminNote: null,
          updatedAt: now,
        })
        .where(eq(contributions.id, existing.id));
      await tx
        .update(contributionReviews)
        .set({
          title: input.title,
          body: input.body,
          bodyFormat,
          bodyTextLength,
        })
        .where(eq(contributionReviews.contributionId, existing.id));

      if (input.status === "published" && existing.status !== "published") {
        await appendEvent({
          actorAuthorId: input.authorId,
          aggregateId: String(existing.id),
          aggregateType: "review",
          payload: { authorId: input.authorId, mediaItemId: input.mediaItemId },
          type: "review.published",
        });
      }

      if (input.status === "submitted" && existing.status !== "submitted") {
        await appendEvent({
          actorAuthorId: input.authorId,
          aggregateId: String(existing.id),
          aggregateType: "review",
          payload: {
            authorId: input.authorId,
            contributionId: existing.id,
            mediaItemId: input.mediaItemId,
          },
          type: "review.submitted",
        });
      }

      return { ok: true as const, id: existing.id };
    }

    const [created] = await tx
      .insert(contributions)
      .values({
        type: "review",
        authorId: input.authorId,
        primaryMediaItemId: input.mediaItemId,
        partId,
        status: input.status,
        submittedAt,
        reviewedAt,
        updatedAt: now,
      })
      .returning({ id: contributions.id });

    if (!created) {
      return { ok: false as const, reason: "not-found" as const };
    }

    await tx.insert(contributionReviews).values({
      contributionId: created.id,
      title: input.title,
      body: input.body,
      bodyFormat,
      bodyTextLength,
    });
    await tx.insert(contributionMediaItems).values({
      contributionId: created.id,
      mediaItemId: input.mediaItemId,
    });

    if (input.status === "published") {
      await appendEvent({
        actorAuthorId: input.authorId,
        aggregateId: String(created.id),
        aggregateType: "review",
        payload: { authorId: input.authorId, mediaItemId: input.mediaItemId },
        type: "review.published",
      });
    }

    if (input.status === "submitted") {
      await appendEvent({
        actorAuthorId: input.authorId,
        aggregateId: String(created.id),
        aggregateType: "review",
        payload: {
          authorId: input.authorId,
          contributionId: created.id,
          mediaItemId: input.mediaItemId,
        },
        type: "review.submitted",
      });
    }

    return { ok: true as const, id: created.id };
  });
}

export async function getAdminContributionReviews(input: {
  authorId?: number | null;
  status?: ContributionStatus | "all";
}) {
  const statusCondition =
    input.status && input.status !== "all"
      ? eq(contributions.status, input.status)
      : inArray(contributions.status, ["submitted", "published", "rejected", "hidden"]);
  const authorCondition = input.authorId ? eq(contributions.authorId, input.authorId) : undefined;

  return db
    .select({
      id: contributions.id,
      status: contributions.status,
      submittedAt: contributions.submittedAt,
      reviewedAt: contributions.reviewedAt,
      updatedAt: contributions.updatedAt,
      adminNote: contributions.adminNote,
      authorId: authors.id,
      authorName: authors.name,
      mediaItemCode: mediaItems.code,
      mediaItemTitle: mediaItems.title,
      reviewTitle: contributionReviews.title,
        partId: contributions.partId,
        partLabel: reviewPartLabelSql(),
      reviewBody: contributionReviews.body,
      bodyFormat: contributionReviews.bodyFormat,
    })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .where(and(eq(contributions.type, "review"), statusCondition, authorCondition))
    .orderBy(desc(contributions.submittedAt), desc(contributions.updatedAt), desc(contributions.id));
}

export async function getSubmittedContributionReviewForAdminView(contributionId: number) {
  const [review] = await db
    .select({
      id: contributions.id,
      status: contributions.status,
      submittedAt: contributions.submittedAt,
      updatedAt: contributions.updatedAt,
      authorId: authors.id,
      authorName: authors.name,
      mediaItemCode: mediaItems.code,
      mediaItemTitle: mediaItems.title,
      reviewTitle: contributionReviews.title,
        partId: contributions.partId,
        partLabel: reviewPartLabelSql(),
      reviewBody: contributionReviews.body,
      bodyFormat: contributionReviews.bodyFormat,
    })
    .from(contributions)
    .innerJoin(contributionReviews, eq(contributionReviews.contributionId, contributions.id))
    .innerJoin(authors, eq(authors.id, contributions.authorId))
    .innerJoin(mediaItems, eq(mediaItems.id, contributions.primaryMediaItemId))
    .where(
      and(
        eq(contributions.id, contributionId),
        eq(contributions.type, "review"),
        eq(contributions.status, "submitted"),
      ),
    )
    .limit(1);

  return review ?? null;
}

export async function reviewContributionReview(input: {
  contributionId: number;
  adminUserId: number;
  decision: Extract<ContributionStatus, "published" | "rejected" | "hidden">;
  adminNote: string | null;
}) {
  const now = new Date();
  const allowedStatuses: ContributionStatus[] =
    input.decision === "hidden"
      ? ["published"]
      : input.decision === "published"
        ? ["submitted", "hidden", "rejected"]
        : ["submitted"];
  return runInDomainEventTransaction(async (tx, appendEvent) => {
    const [previous] = await tx
      .select({
        authorId: contributions.authorId,
        id: contributions.id,
        mediaItemId: contributions.primaryMediaItemId,
        status: contributions.status,
      })
      .from(contributions)
      .where(
        and(
          eq(contributions.id, input.contributionId),
          eq(contributions.type, "review"),
          inArray(contributions.status, allowedStatuses),
        ),
      )
      .limit(1)
      .for("update");

    if (!previous) {
      return null;
    }

    const [review] = await tx
      .update(contributions)
      .set({
        status: input.decision,
        reviewedByAdminId: input.adminUserId,
        reviewedAt: now,
        adminNote: input.adminNote,
        updatedAt: now,
      })
      .where(eq(contributions.id, previous.id))
      .returning({
        authorId: contributions.authorId,
        id: contributions.id,
        mediaItemId: contributions.primaryMediaItemId,
      });

    if (!review) {
      return null;
    }

    if (input.decision === "published") {
      await appendEvent({
        actorAuthorId: null,
        aggregateId: String(review.id),
        aggregateType: "review",
        payload: { authorId: review.authorId, mediaItemId: review.mediaItemId },
        type: "review.published",
      });
      if (previous.status === "submitted") {
        await appendEvent({
          actorAuthorId: null,
          aggregateId: String(review.id),
          aggregateType: "review",
          payload: {
            authorId: review.authorId,
            contributionId: review.id,
            mediaItemId: review.mediaItemId,
          },
          type: "review.approved",
        });
      }
    } else if (previous.status === "submitted") {
      await appendEvent({
        actorAuthorId: null,
        aggregateId: String(review.id),
        aggregateType: "review",
        payload: {
          authorId: review.authorId,
          contributionId: review.id,
          mediaItemId: review.mediaItemId,
        },
        type: "review.rejected",
      });
    }

    const [mediaItem] = await tx
      .select({
        code: mediaItems.code,
        title: mediaItems.title,
      })
      .from(mediaItems)
      .where(eq(mediaItems.id, review.mediaItemId))
      .limit(1);

    return mediaItem
      ? { ...review, mediaItemCode: mediaItem.code, mediaItemTitle: mediaItem.title }
      : null;
  });
}

export async function deleteHiddenContributionReview(contributionId: number) {
  return db.transaction(async (tx) => {
    const [review] = await tx
      .delete(contributions)
      .where(
        and(
          eq(contributions.id, contributionId),
          eq(contributions.type, "review"),
          eq(contributions.status, "hidden"),
        ),
      )
      .returning({
        id: contributions.id,
        mediaItemId: contributions.primaryMediaItemId,
      });

    if (!review) {
      return null;
    }

    const [mediaItem] = await tx
      .select({
        code: mediaItems.code,
        title: mediaItems.title,
      })
      .from(mediaItems)
      .where(eq(mediaItems.id, review.mediaItemId))
      .limit(1);

    return mediaItem
      ? { ...review, mediaItemCode: mediaItem.code, mediaItemTitle: mediaItem.title }
      : null;
  });
}

export async function deleteAuthorDraftContributionReview(
  authorId: number,
  contributionId: number,
) {
  const [review] = await db
    .delete(contributions)
    .where(
      and(
        eq(contributions.id, contributionId),
        eq(contributions.authorId, authorId),
        eq(contributions.type, "review"),
        eq(contributions.status, "draft"),
      ),
    )
    .returning({
      id: contributions.id,
      mediaItemId: contributions.primaryMediaItemId,
    });

  return review ?? null;
}
