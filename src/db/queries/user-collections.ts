import { getAccessibleMediaTypeCodes } from "./media-types";
import { getEditorialDocumentMediaIds } from "@/lib/editorial-documents/model";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { authorAccessProfiles, authors, editorialCollections as collections, editorialDocuments, mediaItems } from "@/db/schema";
import type { DbTransaction } from "@/db/transaction";
import { assertCollectionInput, hydrateCollection, type EditorialCollectionWriteInput } from "./editorial-collections";
import { replaceEditorialDocumentBlocks } from "./editorial-documents";
import { editorialDocumentMediaReferencesSql } from "./editorial-document-references";

type Target = { id: number; version: number };

export async function getOwnedCollection(slug: string, authorId: number) {
  const [row] = await db.select().from(collections)
    .where(and(eq(collections.slug, slug), eq(collections.authorId, authorId)));
  return row ? hydrateCollection(row, authorId) : null;
}

async function lockCollection(tx: DbTransaction, target: Target, authorId?: number) {
  const [row] = await tx.select().from(collections).where(and(
    eq(collections.id, target.id), eq(collections.version, target.version),
    authorId === undefined ? isNotNull(collections.authorId) : eq(collections.authorId, authorId),
  )).for("update");
  if (!row) throw new Error("conflict");
  return row;
}

export async function saveUserCollection(authorId: number, input: EditorialCollectionWriteInput, expected?: Target) {
  await assertCollectionInput(input);
  return db.transaction(async tx => {
    const ids = getEditorialDocumentMediaIds(input.blocks);
    if (ids.length) {
      const allowed = await getAccessibleMediaTypeCodes(authorId, tx);
      const count = await tx.$count(mediaItems, and(inArray(mediaItems.id, ids), inArray(mediaItems.mediaType, allowed)));
      if (count !== ids.length) throw new Error("items-unpublished");
    }
    const values = {
      title: input.title.trim(), description: input.description?.trim() || null,
      coverObjectKey: input.coverObjectKey,
    };
    if (expected) {
      const row = await lockCollection(tx, expected, authorId);
      if (!["draft", "rejected", "approved"].includes(row.reviewStatus)) throw new Error("conflict");
      await replaceEditorialDocumentBlocks(tx, row.documentId, input.blocks);
      let publicationStatus = row.publicationStatus;
      let reviewStatus = row.reviewStatus;
      if (row.reviewStatus === "approved") {
        await assertPublishable(tx, row.documentId);
        const [access] = await tx.select({
          canPublishCollectionsWithoutReview: authorAccessProfiles.canPublishCollectionsWithoutReview,
        }).from(authors)
          .innerJoin(authorAccessProfiles, eq(authorAccessProfiles.id, authors.accessProfileId))
          .where(eq(authors.id, authorId));
        if (!access) throw new Error("conflict");
        if (!access.canPublishCollectionsWithoutReview) {
          publicationStatus = "private";
          reviewStatus = "pending";
        }
      }
      const [updated] = await tx.update(collections).set({
        ...values, publicationStatus, reviewStatus, version: row.version + 1, updatedAt: new Date(),
      }).where(eq(collections.id, row.id)).returning();
      return updated;
    }
    const [document] = await tx.insert(editorialDocuments).values({ kind: "collection" }).returning();
    const [created] = await tx.insert(collections).values({
      ...values, authorId, slug: randomUUID(), documentId: document.id,
    }).returning();
    await replaceEditorialDocumentBlocks(tx, document.id, input.blocks);
    return created;
  });
}

// Lock referenced records through approval, including entries inside groups.
async function assertPublishable(tx: DbTransaction, documentId: number) {
  const refs = editorialDocumentMediaReferencesSql(sql`${documentId}`);
  const rows = await tx.execute<{ status: string }>(sql`
    select m.publication_status as status from media_items m
    where m.id in (select media_item_id from (${refs}) entries)
    order by m.id for share`);
  if (!rows.length) throw new Error("empty");
  if (rows.some(row => row.status !== "published")) throw new Error("items-unpublished");
}

export async function changeOwnedCollection(authorId: number, target: Target, action: "submit" | "unpublish" | "delete") {
  return db.transaction(async tx => {
    const row = await lockCollection(tx, target, authorId);
    if (action === "delete") {
      await tx.delete(editorialDocuments).where(eq(editorialDocuments.id, row.documentId));
      return row;
    }
    let publishNow = false;
    if (action === "submit") {
      if (!["draft", "rejected"].includes(row.reviewStatus)) throw new Error("conflict");
      await assertPublishable(tx, row.documentId);
      const [access] = await tx.select({
        canPublishCollectionsWithoutReview: authorAccessProfiles.canPublishCollectionsWithoutReview,
      }).from(authors)
        .innerJoin(authorAccessProfiles, eq(authorAccessProfiles.id, authors.accessProfileId))
        .where(eq(authors.id, authorId));
      if (!access) throw new Error("conflict");
      publishNow = access.canPublishCollectionsWithoutReview;
    } else if (action !== "unpublish" || row.reviewStatus !== "approved") throw new Error("conflict");
    const [updated] = await tx.update(collections).set({
      publicationStatus: publishNow ? "published" : "private",
      reviewStatus: action === "submit" ? (publishNow ? "approved" : "pending") : "draft",
      reviewReason: null, version: row.version + 1, updatedAt: new Date(),
    }).where(eq(collections.id, row.id)).returning();
    return updated;
  });
}

export async function reviewUserCollection(id: number, version: number, adminId: number, reason: string | null) {
  await db.transaction(async tx => {
    const row = await lockCollection(tx, { id, version });
    if (row.reviewStatus !== "pending") throw new Error("conflict");
    if (reason === null) await assertPublishable(tx, row.documentId);
    else if (!reason.trim() || reason.length > 1000) throw new Error("reason");
    await tx.update(collections).set({
      publicationStatus: reason === null ? "published" : "private",
      reviewStatus: reason === null ? "approved" : "rejected",
      reviewReason: reason?.trim() ?? null, updatedByAdminId: adminId,
      version: row.version + 1, updatedAt: new Date(),
    }).where(eq(collections.id, id));
  });
}

// An author's draft must not permanently prevent archive moderation.
export async function detachCollectionEntry(target: Target, mediaId: number, adminId: number) {
  return db.transaction(async tx => {
    const row = await lockCollection(tx, target);
    const removed = await tx.execute(sql`
      delete from editorial_document_block_items i using editorial_document_blocks b
      where i.block_id = b.id and b.document_id = ${row.documentId} and i.media_item_id = ${mediaId}
      returning i.block_id`);
    const blocks = await tx.execute(sql`
      delete from editorial_document_blocks b where b.document_id = ${row.documentId}
      and (b.media_item_id = ${mediaId} or (b.id = ${removed[0]?.block_id ?? null}
        and not exists (select 1 from editorial_document_block_items i where i.block_id = b.id)))
      returning b.id`);
    if (!removed.length && !blocks.length) throw new Error("conflict");
    await tx.update(collections).set({
      publicationStatus: "private", reviewStatus: "rejected",
      reviewReason: "Администратор убрал запись из подборки. Проверьте содержимое перед повторной отправкой.",
      version: row.version + 1, updatedAt: new Date(), updatedByAdminId: adminId,
    }).where(eq(collections.id, row.id));
    return row.slug;
  });
}
