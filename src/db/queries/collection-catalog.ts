import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { authors, editorialCollections as collections, editorialDocumentBlocks as blocks, editorialDocumentBlockItems as items } from "@/db/schema";
import { containsNormalizedSearchSql } from "@/db/search";
import { resolveCollectionImageUrl } from "@/lib/collections/images";
import { clampPage, getOffset, getTotalPages } from "@/lib/common/pagination";
import { editorialDocumentItemsCountSql } from "./editorial-document-references";

export const publicCollectionCondition = sql`${collections.publicationStatus} = 'published'
  and (${collections.authorId} is null or exists (
    select 1 from authors owner where owner.id = ${collections.authorId}
      and owner.blocked_at is null and owner.merged_into_author_id is null
      and not exists (select 1 from author_accounts account where account.author_id = owner.id and account.status <> 'active')
  ))`;

const summary = {
  id: collections.id, title: collections.title, slug: collections.slug,
  authorId: collections.authorId, authorName: authors.name,
};

export async function getCollectionCatalog(input: {
  tab: "all" | "editorial" | "users" | "mine";
  viewerId?: number;
  authorId?: number;
  q: string;
  page: number;
}) {
  const pageSize = 18;
  const where = and(
    input.tab === "mine" ? eq(collections.authorId, input.viewerId ?? -1) : publicCollectionCondition,
    input.tab === "editorial" ? isNull(collections.authorId) : undefined,
    input.tab === "users" ? isNotNull(collections.authorId) : undefined,
    input.authorId ? eq(collections.authorId, input.authorId) : undefined,
    input.q ? containsNormalizedSearchSql(collections.title, input.q) : undefined,
  );
  const totalCount = await db.$count(collections, where);
  const totalPages = getTotalPages(totalCount, pageSize);
  const page = clampPage(input.page, totalPages);
  const rows = await db.select({
    ...summary, coverObjectKey: collections.coverObjectKey,
    version: collections.version, reviewStatus: collections.reviewStatus,
    reviewReason: collections.reviewReason, publicationStatus: collections.publicationStatus,
    itemsCount: editorialDocumentItemsCountSql(collections.documentId),
  }).from(collections).leftJoin(authors, eq(authors.id, collections.authorId))
    .where(where).orderBy(desc(collections.createdAt), desc(collections.id))
    .limit(pageSize).offset(getOffset(page, pageSize));
  return {
    items: rows.map(row => ({ ...row, coverUrl: resolveCollectionImageUrl(row.coverObjectKey) })),
    totalCount, totalPages, pageSize, page,
  };
}

export function getPublicCollectionsForMedia(mediaId: number) {
  return db.select(summary).from(collections)
    .leftJoin(authors, eq(authors.id, collections.authorId))
    .where(and(publicCollectionCondition, collectionContainsMedia(mediaId)))
    .orderBy(desc(collections.createdAt), desc(collections.id)).limit(12);
}

export function getRecentAuthorCollections(authorId: number) {
  return db.select({ id: collections.id, title: collections.title, slug: collections.slug })
    .from(collections)
    .where(and(eq(collections.authorId, authorId), publicCollectionCondition))
    .orderBy(desc(collections.createdAt), desc(collections.id)).limit(3);
}

export function collectionContainsMedia(mediaId: number) {
  return sql`${collections.documentId} in (
      select ${blocks.documentId} from ${blocks} where ${blocks.mediaItemId} = ${mediaId}
      union
      select ${blocks.documentId} from ${items} join ${blocks} on ${blocks.id} = ${items.blockId}
      where ${items.mediaItemId} = ${mediaId}
    )`;
}
