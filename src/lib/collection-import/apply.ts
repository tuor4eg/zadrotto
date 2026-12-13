import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { authorAccessProfiles, authors, collectionImportEntries, collectionImports, domainEvents, mediaItemMetadata, mediaItems } from "@/db/schema";
import { getPublicationStatusAfterAuthorSubmit } from "@/lib/authors/media-publication";
import { enqueueDomainEventDispatch } from "@/lib/domain-events/queue";
import { generateEntityCode } from "@/lib/common/generated-code";
import { normalizeSearchText } from "@/lib/search/normalize";
import { lockClassificationMutations } from "@/db/queries/classification-lock";
import type { DbTransaction } from "@/db/transaction";
import { withSnapshotJobGuard, type SnapshotJobGuard } from "@/db/queries/provider-snapshots";
import { getAccessibleMediaTypeCodes } from "@/db/queries/media-types";
import { createAuthorPrivateMediaItemWithLimitCheck } from "@/db/operations/author-media-items";
import { findPublishedMediaItemDuplicateCandidatesBatch, submitAuthorMediaItemForPublication } from "@/db/queries/media-items";
import { upsertAuthorRating } from "@/db/queries/ratings";
import { upsertMediaItemMetadata } from "@/db/queries/media-item-metadata";
import { upsertMediaItemProviderSnapshot } from "@/db/queries/media-item-provider-snapshots";
import { getCoverProviderCredentialsForSearch, getCoverProviderRateLimits, getCoverSettings } from "@/db/queries/cover-settings";
import { fetchTmdbFilmMetadata, getSavedTmdbFilmBundle } from "@/lib/providers/tmdb-film-service";
import { fetchTmdbSeriesMetadata, getSavedTmdbSeriesBundle } from "@/lib/providers/tmdb-series-service";
import { uploadExternalCoverCandidate, deleteUploadedCoverFilesIfNeeded, type CoverUploadResult } from "@/lib/covers/storage";
import { enqueueJobRun } from "@/lib/jobs/queue";
import { JobError } from "@/lib/jobs/types";
import type { PublicCandidate } from "./background-model";

class ApplyEntryError extends Error {}

async function prepareMetadata(candidate: PublicCandidate, guard: SnapshotJobGuard, signal: AbortSignal, context: { authorId: number; code: string }) {
  if (!candidate.externalId || (candidate.mediaType !== "film" && candidate.mediaType !== "series")) throw new ApplyEntryError("unsupported-candidate");
  const [providerCredentials, limits, settings] = await Promise.all([
    getCoverProviderCredentialsForSearch(), getCoverProviderRateLimits(), getCoverSettings(),
  ]);
  const input = { provider: "tmdb" as const, mediaType: candidate.mediaType, externalId: candidate.externalId };
  const options = { candidateLimit: 10, tmdbResultScanLimit: 10, providerCredentials, providerRequestMode: "background" as const, providerRateLimits: limits, signal,
    providerResponseMaxMib: settings.providerResponseMaxMib, snapshotJobGuard: guard,
    snapshotReuseAfter: new Date(Date.now() - 24 * 60 * 60 * 1000) };
  const metadata = await (candidate.mediaType === "film" ? fetchTmdbFilmMetadata : fetchTmdbSeriesMetadata)(input, options);
  const bundle = await (candidate.mediaType === "film" ? getSavedTmdbFilmBundle : getSavedTmdbSeriesBundle)(candidate.externalId);
  const payload = bundle.primary.payload;
  const posterPath = payload && typeof payload === "object" && "poster_path" in payload ? payload.poster_path : null;
  let cover: Extract<CoverUploadResult, { ok: true }> | undefined;
  if (typeof posterPath === "string" && /^\/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(posterPath)) {
    const type = candidate.mediaType === "film" ? "movie" : "tv";
    const uploaded = await uploadExternalCoverCandidate({
      authorId: context.authorId, mediaItemCode: context.code, maxBytes: settings.coverMaxBytes, signal,
      candidate: {
        id: `${type}:${candidate.externalId}:${posterPath}`,
        provider: "tmdb", title: candidate.title,
        imageUrl: `https://image.tmdb.org/t/p/w780${posterPath}`, sourcePageUrl: metadata.sourceUrl,
      },
    });
    if (!uploaded.ok) throw new JobError("cover-upload", "Не удалось загрузить обложку.", { retryable: uploaded.retryable !== false });
    cover = uploaded;
  }
  return { metadata, fields: bundle.projection.fields, ...(cover ? { cover } : {}) };
}

/** No HTTP runs inside the fenced business transaction. Every selected row is its own commit. */
export async function applyImportSlice(task: typeof collectionImports.$inferSelect, guard: SnapshotJobGuard, signal: AbortSignal, prepare = prepareMetadata) {
  const rows = await db.select().from(collectionImportEntries).where(and(
    eq(collectionImportEntries.importId, task.id), gt(collectionImportEntries.position, task.applyProcessed),
    isNotNull(collectionImportEntries.selectedCandidate),
  )).orderBy(asc(collectionImportEntries.position)).limit(3);
  const identity = and(eq(collectionImports.id, task.id), eq(collectionImports.authorId, task.authorId), eq(collectionImports.runId, guard.runId));
  const save = <T>(work: (tx: DbTransaction) => Promise<T>) => withSnapshotJobGuard(guard, async tx => {
    signal.throwIfAborted();
    const [current] = await tx.select().from(collectionImports).where(identity).for("update");
    if (!current || current.stage !== "applying") throw new JobError("import-gone", "Импорт недоступен.", { retryable: false });
    const result = await work(tx);
    signal.throwIfAborted();
    return result;
  });
  for (const row of rows) {
    signal.throwIfAborted();
    const candidate = row.selectedCandidate!;
    const code = generateEntityCode({ type: candidate.mediaType, name: candidate.title, uniqueId: randomUUID().slice(0, 8) });
    let publicationEventId: string | undefined;
    let prepared: Awaited<ReturnType<typeof prepare>> | null = null;
    let coverCommitted = false;
    let coverUsed = false;
    let createdMediaItemId: number | undefined;
    try {
      const metadata = prepared = candidate.mediaItemId === undefined ? await prepare(candidate, guard, signal, { authorId: task.authorId, code }) : null;
      if (metadata) {
        const fields = metadata.fields;
        const expectedNames = [candidate.title, candidate.originalTitle].map((name) => normalizeSearchText(name ?? "")).filter(Boolean);
        const actualNames = [fields.title, fields.originalTitle].map((name) => normalizeSearchText(name ?? "")).filter(Boolean);
        if ((candidate.releaseYear !== null && fields.releaseYear !== undefined && candidate.releaseYear !== fields.releaseYear)
          || (actualNames.length > 0 && !actualNames.some((name) => expectedNames.includes(name)))) {
          throw new ApplyEntryError("provider-changed");
        }
      }
      await save(async tx => {
        await lockClassificationMutations(tx);
        const [fresh] = await tx.select().from(collectionImportEntries).where(and(eq(collectionImportEntries.importId, task.id), eq(collectionImportEntries.position, row.position))).for("update");
        if (fresh.applyStatus) return;
        const [author] = await tx.select({ blockedAt: authors.blockedAt, mergedIntoAuthorId: authors.mergedIntoAuthorId,
          isSystem: authors.isSystem, canPublishMediaWithoutReview: authorAccessProfiles.canPublishMediaWithoutReview, maxDraftMediaItems: authorAccessProfiles.maxDraftMediaItems,
          maxDraftMediaItemsPerDay: authorAccessProfiles.maxDraftMediaItemsPerDay })
          .from(authors).innerJoin(authorAccessProfiles, eq(authors.accessProfileId, authorAccessProfiles.id))
          .where(eq(authors.id, task.authorId)).for("share", { of: authors });
        if (!author || author.blockedAt || author.mergedIntoAuthorId || author.isSystem) throw new ApplyEntryError("author-unavailable");
        const accessible = await getAccessibleMediaTypeCodes(task.authorId, tx);
        if (!accessible.includes(candidate.mediaType)) throw new ApplyEntryError("media-type-unavailable");
        let mediaItemId = candidate.mediaItemId;
        let changed = false;
        if (mediaItemId === undefined && metadata) {
          // Recheck identity after provider IO: preview can be several days old.
          const existing = await tx.select({ id: mediaItems.id, status: mediaItems.publicationStatus, authorId: mediaItems.createdByAuthorId })
            .from(mediaItems).innerJoin(mediaItemMetadata, eq(mediaItems.id, mediaItemMetadata.mediaItemId))
            .where(and(eq(mediaItems.mediaType, candidate.mediaType), eq(mediaItemMetadata.sourceProvider, "tmdb"), eq(mediaItemMetadata.sourceExternalId, candidate.externalId!)));
          const usable = existing.filter(item => item.status === "published" || item.authorId === task.authorId);
          if (usable.length > 1) throw new ApplyEntryError("archive-changed");
          if (usable.length === 1) mediaItemId = usable[0].id;
          else if (existing.length) throw new ApplyEntryError("archive-changed");
          else {
            const [duplicates] = await findPublishedMediaItemDuplicateCandidatesBatch([{
              title: row.entry.title, originalTitle: row.entry.originalTitle ?? null,
              aliases: [candidate.title, candidate.originalTitle, metadata.fields.title].filter((value): value is string => Boolean(value)),
            }], tx);
            if (duplicates.length) throw new ApplyEntryError("archive-changed");
            const fields = metadata.fields;
            const title = fields.title || candidate.title;
            const originalTitle = fields.originalTitle ?? candidate.originalTitle;
            const releaseYear = fields.releaseYear ?? candidate.releaseYear;
            const description = fields.description ?? null;
            const created = await createAuthorPrivateMediaItemWithLimitCheck({
              authorId: task.authorId, authorCreationRequestId: createHash("sha256").update(`collection-import:${task.id}:${candidate.mediaType}:${candidate.externalId}`).digest("hex"),
              code, title, originalTitle, releaseYear, description,
              mediaType: candidate.mediaType, franchiseIds: [], mediaCarrierId: null,
              aliases: [],
              coverUrl: metadata.cover?.coverUrl ?? null, coverThumbUrl: metadata.cover?.coverThumbUrl ?? null,
              coverSource: metadata.cover?.source ?? { provider: null, externalId: null, pageUrl: null },
              limits: author,
              afterWrite: async (tx, id) => {
                await upsertMediaItemMetadata({ mediaItemId: id, facts: metadata.metadata.facts, sourceProvider: "tmdb",
                  sourceExternalId: candidate.externalId!, sourceUrl: metadata.metadata.sourceUrl,
                  snapshotReferences: metadata.metadata.snapshotReferences, fetchedAt: new Date(), requestProviderParts: true }, tx);
                await upsertMediaItemProviderSnapshot({ mediaItemId: id, providerCode: "tmdb", externalId: candidate.externalId!,
                  mediaType: candidate.mediaType, title, originalTitle, releaseYear, description,
                  sourceUrl: metadata.metadata.sourceUrl, facts: metadata.metadata.facts }, tx);
              },
            }, tx);
            if (!created.ok) throw new ApplyEntryError(created.reason);
            mediaItemId = created.item.id;
            changed = created.created;
            coverUsed = created.created && Boolean(metadata.cover);
            if (created.created) createdMediaItemId = created.item.id;
            const nextStatus = getPublicationStatusAfterAuthorSubmit(author);
            const published = await submitAuthorMediaItemForPublication({ authorId: task.authorId, mediaItemId, nextStatus }, tx);
            if (!published) throw new ApplyEntryError("record-unavailable");
            const [event] = await tx.select({ id: domainEvents.id }).from(domainEvents)
              .where(and(eq(domainEvents.aggregateType, "media-item"), eq(domainEvents.aggregateId, String(mediaItemId)),
                eq(domainEvents.type, nextStatus === "published" ? "media.published" : "media.submitted")))
              .orderBy(desc(domainEvents.occurredAt)).limit(1);
            publicationEventId = event?.id;
          }
        }
        if (mediaItemId === undefined) throw new ApplyEntryError("record-unavailable");
        const [item] = await tx.select({ status: mediaItems.publicationStatus, authorId: mediaItems.createdByAuthorId, mediaType: mediaItems.mediaType })
          .from(mediaItems).where(eq(mediaItems.id, mediaItemId)).for("share");
        if (!item || item.mediaType !== candidate.mediaType || (item.status !== "published" && item.authorId !== task.authorId)) throw new ApplyEntryError("record-unavailable");
        const rating = row.entry.rating;
        if (task.transferRatings && rating && rating.min === 1 && rating.max === 10 && Number.isInteger(rating.value) && rating.value >= 1 && rating.value <= 10) {
          changed = await upsertAuthorRating({ mediaItemId, authorId: task.authorId, score: rating.value * 10, overwrite: task.overwriteRatings }, tx) || changed;
        }
        await tx.update(collectionImportEntries).set({ applyStatus: changed ? "applied" : "skipped" }).where(and(eq(collectionImportEntries.importId, task.id), eq(collectionImportEntries.position, row.position)));
        await tx.update(collectionImports).set({ ...(changed ? { applied: sql`${collectionImports.applied} + 1` } : { skipped: sql`${collectionImports.skipped} + 1` }), applyProcessed: row.position }).where(identity);
      });
      coverCommitted = coverUsed;
      if (coverCommitted && metadata?.cover?.thumbnailError && createdMediaItemId) await enqueueJobRun({
        type: "media.cover-thumbnails-backfill", source: "event", payload: { mediaItemId: createdMediaItemId },
      });
      if (publicationEventId) await enqueueDomainEventDispatch(publicationEventId);
    } catch (error) {
      if (!(error instanceof ApplyEntryError)) throw error;
      await save(async tx => {
        const [changed] = await tx.update(collectionImportEntries).set({ applyStatus: "error", applyError: error.message })
          .where(and(eq(collectionImportEntries.importId, task.id), eq(collectionImportEntries.position, row.position), sql`${collectionImportEntries.applyStatus} is null`)).returning({ position: collectionImportEntries.position });
        if (changed) await tx.update(collectionImports).set({ applyErrors: sql`${collectionImports.applyErrors} + 1`, applyProcessed: row.position }).where(identity);
      });
    } finally {
      if (prepared?.cover && !coverCommitted) await deleteUploadedCoverFilesIfNeeded(prepared.cover);
    }
  }
  const [remaining] = await db.select({ position: collectionImportEntries.position }).from(collectionImportEntries).where(and(
    eq(collectionImportEntries.importId, task.id), gt(collectionImportEntries.position, rows.at(-1)?.position ?? task.applyProcessed), isNotNull(collectionImportEntries.selectedCandidate),
  )).limit(1);
  if (!remaining) await save(async tx => { await tx.update(collectionImports).set({ stage: "applied" }).where(identity); });
  return !remaining;
}
