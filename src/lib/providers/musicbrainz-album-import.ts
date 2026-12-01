import { isImportableMusicBrainzRelease } from "./musicbrainz-release-policy";
import { buildMusicBrainzCaaSourceUrl } from "@/lib/covers/musicbrainz-caa";
import { createJobRun } from "@/db/queries/jobs";
import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { mediaItems, mediaItemMetadata, providerPartSnapshotLinks, titleParts, jobRuns } from "@/db/schema";
import { attachPartProviderSnapshot, saveProviderSnapshot, withSnapshotJobGuard, type SnapshotJobGuard } from "@/db/queries/provider-snapshots";
import { lockSnapshotEntity, type SnapshotActor } from "./entities";
import { describeMusicBrainzSource, normalizeMusicBrainzAlbum, validateMusicBrainzId } from "./musicbrainz-adapter";
import { getMusicBrainzAlbum, getMusicBrainzCanonicalArtistId } from "./musicbrainz-sql";
import { snapshotHash } from "./snapshot-values";
import type { JSONValue } from "./types";

/** Bounded application shared by explicit imports and resumable discography jobs. */
export async function importMusicBrainzAlbums(input: {
  mediaItemId: number;
  artistMbid: string;
  releaseGroupMbids: readonly string[];
  actor: SnapshotActor;
  signal?: AbortSignal;
  jobGuard?: SnapshotJobGuard;
  /** Entire job payload, committed atomically with the batch. */
  checkpoint?: Record<string, unknown>;
}) {
  input.signal?.throwIfAborted();
  const artistMbid = validateMusicBrainzId(input.artistMbid);
  if (input.releaseGroupMbids.length > 50) throw new Error("MUSICBRAINZ_BATCH_TOO_LARGE");
  const ids = [...new Set(input.releaseGroupMbids.map(validateMusicBrainzId))];
  const canonicalArtistMbid = await getMusicBrainzCanonicalArtistId(artistMbid);
  if (!canonicalArtistMbid) throw new Error("PROVIDER_SOURCE_CHANGED");
  const albums: Array<{ raw: NonNullable<Awaited<ReturnType<typeof getMusicBrainzAlbum>>>; snapshot: Awaited<ReturnType<typeof saveProviderSnapshot>> }> = [];
  for (const id of ids) {
    input.signal?.throwIfAborted();
    const requestStartedAt = new Date();
    const raw = await getMusicBrainzAlbum(id);
    if (!raw || !raw.credits.some(credit => credit.id === canonicalArtistMbid || credit.artist_id === canonicalArtistMbid)) {
      throw new Error("MUSICBRAINZ_ALBUM_ARTIST_MISMATCH");
    }
    if (!isImportableMusicBrainzRelease(raw)) continue;
    input.signal?.throwIfAborted();
    const descriptor = describeMusicBrainzSource(raw.id, "release-group");
    const payload = JSON.parse(JSON.stringify(raw)) as JSONValue;
    const snapshot = await saveProviderSnapshot({
      ...descriptor, payload, payloadHash: snapshotHash(payload), contentType: "application/json",
      requestStartedAt, fetchedAt: new Date(),
    }, input.jobGuard);
    albums.push({ raw, snapshot });
  }

  albums.sort((a, b) => {
    const left = typeof a.raw.first_release_date === "string" ? a.raw.first_release_date : null;
    const right = typeof b.raw.first_release_date === "string" ? b.raw.first_release_date : null;
    return (left === right ? 0 : left === null ? 1 : right === null ? -1 : left.localeCompare(right)) || a.raw.id.localeCompare(b.raw.id);
  });
  input.signal?.throwIfAborted();
  return withSnapshotJobGuard(input.jobGuard, async tx => {
    input.signal?.throwIfAborted();
    await lockSnapshotEntity(tx, { entityType: "media-item", entityId: String(input.mediaItemId) }, input.actor);
    const [source] = await tx.select({ mediaType: mediaItems.mediaType, provider: mediaItemMetadata.sourceProvider, externalId: mediaItemMetadata.sourceExternalId })
      .from(mediaItems).innerJoin(mediaItemMetadata, eq(mediaItems.id, mediaItemMetadata.mediaItemId))
      .where(eq(mediaItems.id, input.mediaItemId));
    if (source?.mediaType !== "music" || source.provider !== "musicbrainz" || source.externalId !== artistMbid) {
      throw new Error("PROVIDER_SOURCE_CHANGED");
    }
    const existing = await tx.select().from(titleParts).where(eq(titleParts.mediaItemId, input.mediaItemId));
    let number = Math.max(0, ...existing.filter(part => part.type === "album").map(part => part.number));
    let sortOrder = Math.max(0, ...existing.map(part => part.sortOrder));
    const partIds: number[] = [];
    for (const { raw, snapshot } of albums) {
      input.signal?.throwIfAborted();
      const projection = normalizeMusicBrainzAlbum(raw.release_status === "Official" ? raw : {
        ...raw, release_mbid: null, release_status: null, release_date: null, track_count: null, medium_count: null, formats: null,
      });
      const posterUrl = raw.cover_release_mbid ? buildMusicBrainzCaaSourceUrl(raw.cover_release_mbid, raw.cover_id) : null;
      let part = existing.find(row => row.sourceProvider === "musicbrainz" && row.externalId === raw.id);
      if (!part) {
        const candidateDate = typeof raw.first_release_date === "string" ? raw.first_release_date : "";
        const parsedDate = new Date(candidateDate);
        const date = /^\d{4}-\d{2}-\d{2}$/.test(candidateDate) &&
          Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === candidateDate
          ? candidateDate : null;
        [part] = await tx.insert(titleParts).values({
          mediaItemId: input.mediaItemId, type: "album", sourceProvider: "musicbrainz", externalId: raw.id,
          number: ++number, sortOrder: ++sortOrder, name: projection.title, year: projection.releaseYear,
          airDate: date, episodeCount: raw.release_status === "Official" && typeof raw.track_count === "number" ? raw.track_count : null,
          posterSourceUrl: posterUrl, facts: projection.facts,
        }).returning();
        existing.push(part);
      }
      // Upgrade the old prepared-only CAA URL, but never take over an editorial source or cover.
      if (posterUrl && !part.coverUrl && !part.coverThumbUrl && (!part.posterSourceUrl || part.posterSourceUrl === projection.coverUrl)) {
        [part] = await tx.update(titleParts).set({ posterSourceUrl: posterUrl }).where(eq(titleParts.id, part.id)).returning();
      }
      if (posterUrl && part.posterSourceUrl === posterUrl && !part.coverUrl && !part.coverThumbUrl) {
        const [active] = await tx.select({ id: jobRuns.id }).from(jobRuns).where(and(
          sql`${jobRuns.type} = 'media.title-part-poster' and ${jobRuns.status} in ('queued','running')`,
          sql`${jobRuns.payload}->>'partId' = ${String(part.id)}`, sql`${jobRuns.payload}->>'imageUrl' = ${posterUrl}`,
        )).limit(1);
        if (!active) await createJobRun({ type: "media.title-part-poster", source: "event", maxAttempts: 3,
          retryBaseSeconds: 60, retryMaxSeconds: 3600, timeoutSeconds: 120,
          payload: { partId: part.id, imageUrl: posterUrl, source: { provider: "musicbrainz", releaseMbid: raw.cover_release_mbid,
            coverId: raw.cover_id, mediaItemId: input.mediaItemId, artistMbid } },
        }, new Date(), tx);
      }
      await attachPartProviderSnapshot(tx, input.mediaItemId, { id: snapshot.id, payloadHash: snapshot.payloadHash });
      await tx.update(providerPartSnapshotLinks).set({ partId: part.id }).where(and(
        eq(providerPartSnapshotLinks.mediaItemId, input.mediaItemId), eq(providerPartSnapshotLinks.snapshotId, snapshot.id),
      ));
      partIds.push(part.id);
    }
    input.signal?.throwIfAborted();
    if (input.jobGuard && input.checkpoint) await tx.update(jobRuns).set({ payload: input.checkpoint, updatedAt: new Date() }).where(eq(jobRuns.id, input.jobGuard.runId));
    return partIds;
  });
}
