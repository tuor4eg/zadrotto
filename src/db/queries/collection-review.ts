import { and, asc, eq, isNotNull } from "drizzle-orm";
import { cache } from "react"

import { db } from "@/db";
import { authors, editorialCollections as collections } from "@/db/schema";

const pendingCollections = and(eq(collections.reviewStatus, "pending"), isNotNull(collections.authorId))

export const getPendingCollectionCount = cache(async () => {
  return db.$count(collections, pendingCollections)
})

export async function getCollectionReviewQueue(page: number) {
  const pageSize = 50;
  const rows = await db.select({
    id: collections.id,
    title: collections.title,
    author: authors.name,
    authorId: authors.id,
    version: collections.version,
    updatedAt: collections.updatedAt,
  }).from(collections)
    .innerJoin(authors, eq(authors.id, collections.authorId))
    .where(pendingCollections)
    .orderBy(asc(collections.updatedAt), asc(collections.id))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize);
  return { items: rows.slice(0, pageSize), hasNext: rows.length > pageSize };
}
