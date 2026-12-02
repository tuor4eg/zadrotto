import { attachPartProviderSnapshot, providerRequestStartedAt, saveProviderSnapshot, withSnapshotJobGuard } from "@/db/queries/provider-snapshots";
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { mediaItemMetadata, mediaItems, providerPartSnapshotLinks, titleParts } from "@/db/schema";
import { getTitlePartPosterSource } from "@/db/queries/title-parts-sync";
import { deleteUploadedCoverFilesIfNeeded, uploadTitlePartPoster, uploadMusicBrainzTitlePartPoster } from "@/lib/covers/storage";
import { JobError, type JobHandlerDefinition } from "@/lib/jobs/types";

import { lockSnapshotEntity } from "@/lib/providers/entities";
import { snapshotHash } from "@/lib/providers/snapshot-values";
import { buildMusicBrainzCaaSourceUrl, describeMusicBrainzCaaSource, fetchMusicBrainzCaaImage, fetchMusicBrainzCaaMetadata, parseMusicBrainzCaaSource, selectMusicBrainzCaaImage, type MusicBrainzCaaSource } from "@/lib/covers/musicbrainz-caa";
import type { DbTransaction } from "@/db/transaction";

type Payload = { partId: number; imageUrl: string; source?: MusicBrainzCaaSource };
type PosterState = NonNullable<Awaited<ReturnType<typeof getTitlePartPosterSource>>>;
async function lockMusicBrainzPoster(tx: DbTransaction, payload: Payload, previous: PosterState) {
  const source = payload.source!;
  await lockSnapshotEntity(tx, { entityType: "media-item", entityId: String(source.mediaItemId) }, { kind: "system" });
  const [metadata] = await tx.select({ provider: mediaItemMetadata.sourceProvider, sourceMbid: mediaItemMetadata.sourceExternalId, facts: mediaItemMetadata.facts, mediaType: mediaItems.mediaType })
    .from(mediaItemMetadata).innerJoin(mediaItems, eq(mediaItems.id, mediaItemMetadata.mediaItemId)).where(eq(mediaItemMetadata.mediaItemId, source.mediaItemId));
  if (metadata?.mediaType !== "music" || metadata.provider !== "musicbrainz" || metadata.sourceMbid !== (source.workMbid ?? source.artistMbid) || (metadata.facts.musicBrainzWork === true) !== Boolean(source.workMbid)) return false;
  const [part] = await tx.select().from(titleParts).where(and(eq(titleParts.id, payload.partId), eq(titleParts.mediaItemId, source.mediaItemId))).for("update");
  return Boolean(part && part.type === "album" && part.sourceProvider === "musicbrainz" && part.posterSourceUrl === payload.imageUrl && !part.coverUrl && !part.coverThumbUrl && part.updatedAt.getTime() === previous.updatedAt.getTime());
}
async function executeMusicBrainzPoster(payload: Payload, previous: PosterState, guard: { runId: number; lockToken: string } | undefined, signal: AbortSignal) {
  if (previous.coverUrl || previous.coverThumbUrl || previous.mediaItemId !== payload.source!.mediaItemId) return;
  if (!await withSnapshotJobGuard(guard, tx => lockMusicBrainzPoster(tx, payload, previous))) return;
  const requestStartedAt = await providerRequestStartedAt();
  const raw = await fetchMusicBrainzCaaMetadata(payload.source!.releaseMbid, { signal });
  if (raw === null) return;
  signal.throwIfAborted();
  const snapshot = await saveProviderSnapshot({ ...describeMusicBrainzCaaSource(payload.source!.releaseMbid), payload: raw, payloadHash: snapshotHash(raw), contentType: "application/json", requestStartedAt, fetchedAt: new Date() }, guard);
  const attached = await withSnapshotJobGuard(guard, async tx => {
    signal.throwIfAborted();
    if (!await lockMusicBrainzPoster(tx, payload, previous)) return false;
    await attachPartProviderSnapshot(tx, payload.source!.mediaItemId, { id: snapshot.id, payloadHash: snapshot.payloadHash });
    await tx.update(providerPartSnapshotLinks).set({ partId: payload.partId }).where(and(eq(providerPartSnapshotLinks.mediaItemId, payload.source!.mediaItemId), eq(providerPartSnapshotLinks.snapshotId, snapshot.id)));
    return true;
  });
  if (!attached) return;
  const imageUrl = selectMusicBrainzCaaImage(snapshot.payload, payload.source!.coverId, payload.source!.releaseMbid);
  if (!imageUrl) return;
  const image = await fetchMusicBrainzCaaImage(imageUrl, { signal, releaseMbid: payload.source!.releaseMbid });
  if (!image) return;
  const uploaded = await uploadMusicBrainzTitlePartPoster({ partId: payload.partId, image, sourceUrl: payload.imageUrl, releaseMbid: payload.source!.releaseMbid, signal });
  if (!uploaded.ok) throw new JobError(uploaded.error, "Не удалось загрузить обложку альбома.", { retryable: uploaded.retryable ?? false });
  let installed = false;
  try {
    if (uploaded.thumbnailError) throw new JobError(uploaded.thumbnailError, "Не удалось создать миниатюру альбома.", { retryable: uploaded.thumbnailRetryable ?? false });
    installed = await withSnapshotJobGuard(guard, async tx => {
      signal.throwIfAborted();
      if (!await lockMusicBrainzPoster(tx, payload, previous)) return false;
      await tx.update(titleParts).set({ coverUrl: uploaded.coverUrl, coverThumbUrl: uploaded.coverThumbUrl, updatedAt: new Date() }).where(eq(titleParts.id, payload.partId));
      return true;
    });
  } finally { if (!installed) await deleteUploadedCoverFilesIfNeeded(uploaded); }
}

export const titlePartPosterHandler: JobHandlerDefinition<Payload> = {
  type: "media.title-part-poster", label: "Загрузка постера части записи", schedulable: false,
  defaultMaxAttempts: 3, defaultTimeoutSeconds: 120,
  parsePayload(value) {
    const input = value as Partial<Payload> | null;
    const source = input?.source === undefined ? undefined : parseMusicBrainzCaaSource(input.source);
    const validUrl = source ? input?.imageUrl === buildMusicBrainzCaaSourceUrl(source) : typeof input?.imageUrl === "string" && /^https:\/\/image\.tmdb\.org\/t\/p\/[a-z0-9]+\/[^?#]+$/i.test(input.imageUrl);
    if (!input || !Number.isSafeInteger(input.partId) || input.partId! <= 0 || !validUrl || source === null
      || Object.keys(input).some(key => !["partId", "imageUrl", "source"].includes(key))) {
      throw new JobError("invalid-payload", "Некорректный источник постера части.", { retryable: false });
    }
    return { partId: input.partId!, imageUrl: input.imageUrl!, ...(source ? { source } : {}) };
  },
  async execute({ payload, runId, lockToken, signal }) {
    const jobGuard = lockToken ? { runId, lockToken } : undefined;
    signal.throwIfAborted();
    const previous = await getTitlePartPosterSource(payload.partId, payload.imageUrl);
    if (!previous) return;
    if (payload.source) {
      if (!jobGuard) throw new JobError("lease-lost", "Задача потеряла право выполнения.", { retryable: false });
      return executeMusicBrainzPoster(payload, previous, jobGuard, signal);
    }
    const uploaded = await uploadTitlePartPoster({ ...payload, signal });
    if (!uploaded.ok) throw new JobError(uploaded.error, "Не удалось загрузить постер части.", { retryable: uploaded.error === "cover-upload" });
    if (uploaded.thumbnailError) {
      await deleteUploadedCoverFilesIfNeeded(uploaded);
      throw new JobError(uploaded.thumbnailError, "Не удалось создать миниатюру части.", { retryable: uploaded.thumbnailError === "cover-thumbnail-upload" });
    }
    let installed = false;
    try {
      const rows = await withSnapshotJobGuard(jobGuard, async tx => {
        signal.throwIfAborted();
        return tx.update(titleParts).set({ coverUrl: uploaded.coverUrl, coverThumbUrl: uploaded.coverThumbUrl, updatedAt: new Date() })
          .where(and(eq(titleParts.id, payload.partId), eq(titleParts.posterSourceUrl, payload.imageUrl),
            sql`${titleParts.coverUrl} is not distinct from ${previous.coverUrl}`,
            sql`${titleParts.coverThumbUrl} is not distinct from ${previous.coverThumbUrl}`)).returning({ id: titleParts.id });
      });
      installed = rows.length > 0;
    } finally {
      // Every upload has a unique key: an obsolete worker can only delete its own files.
      if (!installed) await deleteUploadedCoverFilesIfNeeded(uploaded);
    }
    if (installed) {
      // A cleanup failure must not rerun the upload and replace the successful poster.
      try { await deleteUploadedCoverFilesIfNeeded(previous); }
      catch (error) { console.error("title part old poster cleanup failed", { partId: payload.partId, error: error instanceof Error ? error.name : "unknown" }); }
    }
  },
};
