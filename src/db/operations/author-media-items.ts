import { persistedCoverImageType } from "@/lib/covers/image-type";
import { requireFranchiseManagerForExecutor } from "@/db/queries/franchise-access";
import { assignExistingTagsToNewDraft } from "@/db/queries/tags";
import { getAccessibleMediaTypeCodes, getMediaTypeCodeFilterSql } from "@/db/queries/media-types";
import type { NewEntryRelationship } from "@/lib/media/entry-sources";
import { PUBLISHED_PUBLICATION_STATUS } from "@/lib/media/publication-status";
import { lockClassificationMutations } from "@/db/queries/classification-lock";
import { and, asc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { entrySources, mediaItems } from "@/db/schema";
import { type DbTransaction, lockAuthorForTransaction, runInTransaction } from "@/db/transaction";
import type { AuthorMediaItemInput } from "@/db/queries/media-items";
import {
  getAuthorPrivateMediaItemLimitUsageForExecutor,
  setMediaItemFranchisesForExecutor,
  setMediaItemTitleAliasesForExecutor,
} from "@/db/queries/media-items";
import {
  checkAuthorPrivateMediaLimit,
  getPrivateMediaLimitWindowStart,
  type AuthorPrivateMediaLimitResult,
} from "@/lib/authors/private-media-limits";

type CreateAuthorPrivateMediaItemInput = AuthorMediaItemInput & {
  authorCreationRequestId: string;
  tagIds?: readonly number[];
  newTagTitles?: readonly string[];
  entryRelationship?: NewEntryRelationship | null;
  entryRelationships?: readonly NewEntryRelationship[];
  limits: {
    maxDraftMediaItems: number | null;
    maxDraftMediaItemsPerDay: number | null;
  };
};

type CreateAuthorPrivateMediaItemResult =
  | {
      ok: true;
      created: boolean;
      item: {
        id: number;
        code: string;
        publicationStatus: "private" | "submitted" | "published" | "rejected";
      };
    }
  | Extract<AuthorPrivateMediaLimitResult, { ok: false }>;

export async function getAuthorMediaItemByCreationRequestId(input: {
  authorCreationRequestId: string;
  authorId: number;
}) {
  const [item] = await db
    .select({
      id: mediaItems.id,
      code: mediaItems.code,
      publicationStatus: mediaItems.publicationStatus,
    })
    .from(mediaItems)
    .where(
      and(
        eq(mediaItems.createdByAuthorId, input.authorId),
        eq(mediaItems.authorCreationRequestId, input.authorCreationRequestId),
      ),
    )
    .limit(1);

  return item ?? null;
}

export async function createAuthorPrivateMediaItemWithLimitCheck(
  input: CreateAuthorPrivateMediaItemInput,
  transaction?: DbTransaction,
): Promise<CreateAuthorPrivateMediaItemResult> {
  const work = async (tx: DbTransaction): Promise<CreateAuthorPrivateMediaItemResult> => {
    await lockClassificationMutations(tx);
    await lockAuthorForTransaction(tx, input.authorId);

    const [existingItem] = await tx
      .select({
        id: mediaItems.id,
        code: mediaItems.code,
        publicationStatus: mediaItems.publicationStatus,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.createdByAuthorId, input.authorId),
          eq(mediaItems.authorCreationRequestId, input.authorCreationRequestId),
        ),
      )
      .limit(1);

    if (existingItem) {
      return { ok: true, created: false, item: existingItem };
    }

    const usage = await getAuthorPrivateMediaItemLimitUsageForExecutor(tx, {
      authorId: input.authorId,
      since: getPrivateMediaLimitWindowStart(),
    });
    const limit = checkAuthorPrivateMediaLimit({
      limits: input.limits,
      usage,
    });

    if (!limit.ok) {
      return limit;
    }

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
        authorCreationRequestId: input.authorCreationRequestId,
        createdByAuthorId: input.authorId,
        publicationStatus: "private",
      })
      .returning({
        id: mediaItems.id,
        code: mediaItems.code,
        publicationStatus: mediaItems.publicationStatus,
      });

    if (!item) {
      throw new Error("Failed to create author media item");
    }

    if (input.franchiseIds.length) await requireFranchiseManagerForExecutor(tx, input.authorId);
    await setMediaItemFranchisesForExecutor(tx, item.id, input.franchiseIds);
    await setMediaItemTitleAliasesForExecutor(tx, item.id, input.aliases ?? []);
    if (input.tagIds?.length || input.newTagTitles?.length) {
      await assignExistingTagsToNewDraft(tx, { mediaItemId: item.id, authorId: input.authorId, tagIds: input.tagIds ?? [], newTagTitles: input.newTagTitles });
    }
    const relationships = input.entryRelationships ?? (input.entryRelationship ? [input.entryRelationship] : []);
    if (relationships.length) {
      const targetIds = [...new Set(relationships.map(relationship => relationship.targetId))];
      const accessibleTypes = await getAccessibleMediaTypeCodes(input.authorId, tx);
      const targets = await tx.select({ id: mediaItems.id }).from(mediaItems)
        .where(and(
          inArray(mediaItems.id, targetIds),
          eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
          getMediaTypeCodeFilterSql(mediaItems.mediaType, accessibleTypes),
        )).orderBy(asc(mediaItems.id)).for("share");
      if (targets.length !== targetIds.length) throw new Error("invalid-entry-relationship");

      await tx.insert(entrySources).values(relationships.map(({ direction, targetId }) => direction === "source"
        ? { entryId: item.id, sourceEntryId: targetId }
        : { entryId: targetId, sourceEntryId: item.id }));
    }
    await input.afterWrite?.(tx,item.id);

    return { ok: true, created: true, item };
  };
  return transaction ? work(transaction) : runInTransaction(work);
}
