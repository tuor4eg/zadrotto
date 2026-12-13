import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { authorMediaStatuses, mediaItems } from "@/db/schema";
import { getMediaTypeCodeFilterSql } from "./media-types";

function wantedConditions(authorId: number, mediaTypeCodes: readonly string[]) {
  return and(
    eq(authorMediaStatuses.authorId, authorId), eq(authorMediaStatuses.status, "wanted"),
    eq(mediaItems.publicationStatus, "published"), getMediaTypeCodeFilterSql(mediaItems.mediaType, mediaTypeCodes),
  );
}

/** Caller verifies journal access; queries return only published, accessible records. */
export function getRecentAuthorWantedItems(authorId: number, mediaTypeCodes: readonly string[], limit = 8) {
  return db.select({ mediaItemId: authorMediaStatuses.mediaItemId, addedAt: authorMediaStatuses.updatedAt, id: authorMediaStatuses.id })
    .from(authorMediaStatuses).innerJoin(mediaItems, eq(mediaItems.id, authorMediaStatuses.mediaItemId))
    .where(wantedConditions(authorId, mediaTypeCodes))
    .orderBy(desc(authorMediaStatuses.updatedAt), desc(authorMediaStatuses.id)).limit(Math.max(1, Math.min(150, limit)));
}
