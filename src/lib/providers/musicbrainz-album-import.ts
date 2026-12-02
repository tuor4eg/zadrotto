import { getMusicBrainzWorkReleases } from "@/db/queries/musicbrainz-works";
import { applyMusicBrainzWorkMetadata } from "./musicbrainz-work-metadata";
import { isImportableMusicBrainzRelease } from "./musicbrainz-release-policy";
import { buildMusicBrainzCaaSourceUrl } from "@/lib/covers/musicbrainz-caa";
import { createJobRun } from "@/db/queries/jobs";
import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { mediaItems, mediaItemMetadata, providerPartSnapshotLinks, titleParts, jobRuns } from "@/db/schema";
import { attachPartProviderSnapshot, getProviderSnapshot, saveProviderSnapshot, withSnapshotJobGuard, type SnapshotJobGuard } from "@/db/queries/provider-snapshots";
import { lockSnapshotEntity, type SnapshotActor } from "./entities";
import { describeMusicBrainzSource, musicBrainzReleaseGroupSnapshot, normalizeMusicBrainzAlbum, validateMusicBrainzId, type MusicBrainzAlbum } from "./musicbrainz-adapter";
import { getMusicBrainzAlbum, getMusicBrainzCanonicalArtistId, isOfficialMusicBrainzWorkRelease } from "./musicbrainz-sql";

/** Bounded application shared by explicit imports and resumable discography jobs. */
export async function importMusicBrainzAlbums(input: {
  mediaItemId: number;
  artistMbid?: string;
  workAnchorMbid?: string;
  releaseGroupMbids: readonly string[];
  actor: SnapshotActor;
  signal?: AbortSignal;
  jobGuard?: SnapshotJobGuard;
  /** Entire job payload, committed atomically with the batch. */
  checkpoint?: Record<string, unknown>;
}) {
  input.signal?.throwIfAborted();
  const isWork = input.workAnchorMbid !== undefined;
  const parentMbid = validateMusicBrainzId(input.workAnchorMbid ?? input.artistMbid ?? "");
  if (input.releaseGroupMbids.length > 50) throw new Error("MUSICBRAINZ_BATCH_TOO_LARGE");
  const ids = [...new Set(input.releaseGroupMbids.map(validateMusicBrainzId))];
  const canonicalArtistMbid = isWork ? null : await getMusicBrainzCanonicalArtistId(parentMbid);
  if (!isWork && !canonicalArtistMbid) throw new Error("PROVIDER_SOURCE_CHANGED");
  const albums: Array<{ mbid: string; raw: NonNullable<Awaited<ReturnType<typeof getMusicBrainzAlbum>>>; snapshot: Awaited<ReturnType<typeof saveProviderSnapshot>> }> = [];
  for (const id of ids) {
    input.signal?.throwIfAborted();
    const requestStartedAt = new Date();
    const raw = await getMusicBrainzAlbum(id);
    if (isWork && (!raw || !isOfficialMusicBrainzWorkRelease(raw))) {
      // The editor confirmed this evidence while the group was official.
      const saved = await getProviderSnapshot(describeMusicBrainzSource(id, "release-group"));
      const previous = saved?.payload as unknown as MusicBrainzAlbum | undefined;
      if (saved && previous && isOfficialMusicBrainzWorkRelease(previous)) albums.push({ mbid: id, raw: previous, snapshot: saved });
      continue;
    }
    if (!raw || (!isWork && !raw.credits.some(credit => credit.id === canonicalArtistMbid || credit.artist_id === canonicalArtistMbid))) {
      throw new Error("MUSICBRAINZ_ALBUM_ARTIST_MISMATCH");
    }
    if (!isWork && !isImportableMusicBrainzRelease(raw)) continue;
    input.signal?.throwIfAborted();
    const snapshot = await saveProviderSnapshot(musicBrainzReleaseGroupSnapshot(raw, requestStartedAt), input.jobGuard);
    albums.push({ mbid: isWork ? id : raw.id, raw, snapshot });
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
    const [source] = await tx.select({ mediaType: mediaItems.mediaType, provider: mediaItemMetadata.sourceProvider, externalId: mediaItemMetadata.sourceExternalId, facts: mediaItemMetadata.facts })
      .from(mediaItems).innerJoin(mediaItemMetadata, eq(mediaItems.id, mediaItemMetadata.mediaItemId))
      .where(eq(mediaItems.id, input.mediaItemId));
    if (source?.mediaType !== "music" || source.provider !== "musicbrainz" || source.externalId !== parentMbid || (source.facts.musicBrainzWork === true) !== isWork) {
      throw new Error("PROVIDER_SOURCE_CHANGED");
    }
    const confirmed = isWork ? new Set((await getMusicBrainzWorkReleases(input.mediaItemId, tx)).filter(row => !row.excluded).map(row => row.mbid)) : null;
    // A concurrent save queued a new import with its own complete composition.
    if (confirmed && (confirmed.size !== ids.length || ids.some(id => !confirmed.has(id)))) return [];
    const existing = await tx.select().from(titleParts).where(eq(titleParts.mediaItemId, input.mediaItemId));
    let number = Math.max(0, ...existing.filter(part => part.type === "album").map(part => part.number));
    let sortOrder = Math.max(0, ...existing.map(part => part.sortOrder));
    const partIds: number[] = [];
    for (const { mbid, raw, snapshot } of albums) {
      input.signal?.throwIfAborted();
      const projection = normalizeMusicBrainzAlbum(raw.release_status === "Official" ? raw : {
        ...raw, release_mbid: null, release_status: null, release_date: null, track_count: null, medium_count: null, formats: null,
      });
      const posterUrl = raw.cover_release_mbid ? buildMusicBrainzCaaSourceUrl(raw.cover_release_mbid, raw.cover_id) : null;
      let part = existing.find(row => row.sourceProvider === "musicbrainz" && row.externalId === mbid);
      if (!part) {
        const candidateDate = typeof raw.first_release_date === "string" ? raw.first_release_date : "";
        const parsedDate = new Date(candidateDate);
        const date = /^\d{4}-\d{2}-\d{2}$/.test(candidateDate) &&
          Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === candidateDate
          ? candidateDate : null;
        [part] = await tx.insert(titleParts).values({
          mediaItemId: input.mediaItemId, type: "album", sourceProvider: "musicbrainz", externalId: mbid,
          number: ++number, sortOrder: ++sortOrder, name: projection.title, year: projection.releaseYear,
          airDate: date, episodeCount: raw.release_status === "Official" && typeof raw.track_count === "number" ? raw.track_count : null,
          posterSourceUrl: posterUrl, facts: isWork ? { ...projection.facts, musicBrainzAuthorVersion: null } : projection.facts,
        }).returning();
        existing.push(part);
      } else if (isWork) {
        const updatedFacts = sql`${titleParts.facts} || ${JSON.stringify({
          ...projection.facts, musicBrainzAuthorVersion: part.facts.musicBrainzAuthorVersion ?? null,
        })}::jsonb`;
        const [updated] = await tx.update(titleParts).set({ facts: updatedFacts, updatedAt: new Date() })
          .where(and(eq(titleParts.id, part.id), sql`${titleParts.facts} IS DISTINCT FROM (${updatedFacts})`)).returning();
        if (updated) part = updated;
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
            coverId: raw.cover_id, mediaItemId: input.mediaItemId, ...(isWork ? { workMbid: parentMbid } : { artistMbid: parentMbid }) } },
        }, new Date(), tx);
      }
      await attachPartProviderSnapshot(tx, input.mediaItemId, { id: snapshot.id, payloadHash: snapshot.payloadHash });
      await tx.update(providerPartSnapshotLinks).set({ partId: part.id }).where(and(
        eq(providerPartSnapshotLinks.mediaItemId, input.mediaItemId), eq(providerPartSnapshotLinks.snapshotId, snapshot.id),
      ));
      partIds.push(part.id);
    }
    input.signal?.throwIfAborted();
    if (confirmed) {
      await applyMusicBrainzWorkMetadata(tx, input.mediaItemId, parentMbid, source.facts, albums, existing.filter(part =>
        part.sourceProvider === "musicbrainz" && part.externalId && confirmed.has(part.externalId)));
    }
    if (input.jobGuard && input.checkpoint) await tx.update(jobRuns).set({ payload: input.checkpoint, updatedAt: new Date() }).where(eq(jobRuns.id, input.jobGuard.runId));
    return partIds;
  });
}
