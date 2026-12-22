import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env.EDITORIAL_COLLECTIONS_TEST_DATABASE_URL;
test("owner, admin and public views follow the reviewed collection version", { skip: !url }, async () => {
  process.env.DATABASE_URL = url;
  const { db, getDbClient } = await import("../src/db");
  const { eq, inArray } = await import("drizzle-orm");
  const { authors, adminUsers, mediaItems, editorialDocuments, authorAccessProfiles } = await import("../src/db/schema");
  const { detachCollectionEntry, saveUserCollection, changeOwnedCollection, reviewUserCollection, getOwnedCollection } = await import("../src/db/queries/user-collections");
  const { getCollectionCatalog, getPublicCollectionsForMedia } = await import("../src/db/queries/collection-catalog");
  const { getCollectionReviewQueue } = await import("../src/db/queries/collection-review");
  const { getPublishedEditorialCollections, getPublishedEditorialCollectionBySlug, getCollectionImageAccess,
    deleteEditorialCollection, setEditorialCollectionPublicationStatus } = await import("../src/db/queries/editorial-collections");
  const key = randomUUID();
  const cover = `collections/${key}.webp`;
  const [admin] = await db.insert(adminUsers).values({ login: key, passwordHash: "test" }).returning();
  const [regular] = await db.select({ id: authorAccessProfiles.id }).from(authorAccessProfiles).where(eq(authorAccessProfiles.code, "regular"));
  const [trusted] = await db.select({ id: authorAccessProfiles.id }).from(authorAccessProfiles).where(eq(authorAccessProfiles.code, "trusted"));
  const people = await db.insert(authors).values([1, 2, 3].map(n => ({
    name: "Автор " + n, code: key + n, accessProfileId: n === 3 ? trusted.id : regular.id,
  }))).returning();
  const [owner, other, trustedOwner] = people;
  const [item] = await db.insert(mediaItems).values({ code: key, title: "Кино", mediaType: "film", publicationStatus: "published" }).returning();
  const input = { title: "Ёлки " + key, description: null, coverObjectKey: cover,
    blocks: [{ type: "entry_group" as const, mediaItemIds: [item.id], title: null, description: null }] };
  const draft = await saveUserCollection(owner.id, input);
  const visible = async (expected: boolean) => {
    const catalog = await getCollectionCatalog({ tab: "users", q: "елки " + key, page: 1 });
    assert.equal(catalog.items.some(x => x.id === draft.id), expected);
    assert.equal((await getPublishedEditorialCollections()).some(x => x.id === draft.id), expected);
    assert.equal((await getPublicCollectionsForMedia(item.id)).some(x => x.id === draft.id), expected);
    assert.equal((await getCollectionImageAccess(cover)).visible, expected);
    assert.equal(Boolean(await getPublishedEditorialCollectionBySlug(draft.slug)), expected);
  };
  try {
    await visible(false);
    assert.equal(await getOwnedCollection(draft.slug, other.id), null);
    await assert.rejects(saveUserCollection(other.id, input, draft), /conflict/);
    await assert.rejects(changeOwnedCollection(other.id, draft, "delete"), /conflict/);
    assert.equal(await deleteEditorialCollection(draft.id), null);
    assert.equal(await setEditorialCollectionPublicationStatus(draft.id, "published", admin.id), null);
    const pending = await changeOwnedCollection(owner.id, draft, "submit");
    assert.ok((await getCollectionReviewQueue(1)).items.some(x => x.id === draft.id));
    await assert.rejects(saveUserCollection(owner.id, input, pending), /conflict/);
    await reviewUserCollection(draft.id, pending.version, admin.id, "Исправьте");
    const rejected = await getOwnedCollection(draft.slug, owner.id);
    assert.equal(rejected?.reviewReason, "Исправьте");
    const saved = await saveUserCollection(owner.id, input, rejected!);
    const next = await changeOwnedCollection(owner.id, saved, "submit");
    await assert.rejects(reviewUserCollection(draft.id, pending.version, admin.id, null), /conflict/);
    await visible(false);
    await reviewUserCollection(draft.id, next.version, admin.id, null);
    await visible(true);
    const current = await getOwnedCollection(draft.slug, owner.id);
    const edited = await saveUserCollection(owner.id, input, current!);
    assert.equal(edited.reviewStatus, "pending");
    await visible(false);
    await reviewUserCollection(draft.id, edited.version, admin.id, null);
    await visible(true);
    const republished = await getOwnedCollection(draft.slug, owner.id);
    const privateRow = await changeOwnedCollection(owner.id, republished!, "unpublish");
    await visible(false);
    const again = await changeOwnedCollection(owner.id, privateRow, "submit");
    await reviewUserCollection(draft.id, again.version, admin.id, null);
    await visible(true);
    const approved = await getOwnedCollection(draft.slug, owner.id);
    await detachCollectionEntry(approved!, item.id, admin.id);
    await visible(false);
    const detached = await getOwnedCollection(draft.slug, owner.id);
    assert.equal(detached?.blocks.length, 0);
    await assert.rejects(changeOwnedCollection(owner.id, detached!, "submit"), /empty/);
    await changeOwnedCollection(owner.id, (await getOwnedCollection(draft.slug, owner.id))!, "delete");
    assert.equal(await getOwnedCollection(draft.slug, owner.id), null);
    const trustedDraft = await saveUserCollection(trustedOwner.id, { ...input, title: "Доверенная " + key });
    const published = await changeOwnedCollection(trustedOwner.id, trustedDraft, "submit");
    assert.equal(published.reviewStatus, "approved");
    assert.equal(published.publicationStatus, "published");
    assert.equal((await getCollectionReviewQueue(1)).items.some(x => x.id === trustedDraft.id), false);
    await db.delete(editorialDocuments).where(eq(editorialDocuments.id, trustedDraft.documentId));
  } finally {
    await db.delete(editorialDocuments).where(eq(editorialDocuments.id, draft.documentId));
    await db.delete(mediaItems).where(eq(mediaItems.id, item.id));
    await db.delete(authors).where(inArray(authors.id, people.map(p => p.id)));
    await db.delete(adminUsers).where(eq(adminUsers.id, admin.id));
    await getDbClient().end();
  }
});
