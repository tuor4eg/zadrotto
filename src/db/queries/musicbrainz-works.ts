import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  contributions, mediaItemMetadata, mediaItems, musicBrainzWorkReleases,
  providerPartSnapshotLinks, ratings, titleParts,
} from "@/db/schema";
import type { DbTransaction } from "@/db/transaction";
import { musicBrainzReleaseGroupSnapshot, validateMusicBrainzId, type MusicBrainzAlbum } from "@/lib/providers/musicbrainz-adapter";
import { getMusicBrainzAlbum, getMusicBrainzReleaseGroupRedirects, isOfficialMusicBrainzWorkRelease } from "@/lib/providers/musicbrainz-sql";
import { createJobRun } from "./jobs";
import { upsertProviderSnapshot } from "./provider-snapshots";

export const MUSICBRAINZ_WORK_IMPORT_JOB = "media.musicbrainz-work-import";
export const MAX_WORK_RELEASES = 50;

export class MusicBrainzWorkError extends Error {
  constructor(public readonly code: string, public readonly existingCode?: string) {
    super(code);
  }
}

export function getMusicBrainzWorkReleases(mediaItemId: number, tx: DbTransaction | typeof db = db) {
  return tx.select({
    mbid: musicBrainzWorkReleases.releaseGroupMbid,
    excluded: musicBrainzWorkReleases.excluded,
    name: titleParts.name,
    year: titleParts.year,
    posterSourceUrl: titleParts.posterSourceUrl,
  }).from(musicBrainzWorkReleases).leftJoin(titleParts, and(
    eq(titleParts.mediaItemId, musicBrainzWorkReleases.mediaItemId),
    eq(titleParts.sourceProvider, "musicbrainz"),
    sql`${titleParts.externalId} = ${musicBrainzWorkReleases.releaseGroupMbid}::text`,
  )).where(eq(musicBrainzWorkReleases.mediaItemId, mediaItemId));
}

export async function findMusicBrainzWorkOwner(mbids: string[], tx: DbTransaction | typeof db = db, exceptMediaItemId?: number) {
  if (!mbids.length) return null;
  const [owner] = await tx.select({ id: mediaItems.id, code: mediaItems.code, publicationStatus: mediaItems.publicationStatus })
    .from(musicBrainzWorkReleases).innerJoin(mediaItems, eq(mediaItems.id, musicBrainzWorkReleases.mediaItemId))
    .where(and(inArray(musicBrainzWorkReleases.releaseGroupMbid, mbids), eq(musicBrainzWorkReleases.excluded, false),
      exceptMediaItemId ? sql`${musicBrainzWorkReleases.mediaItemId} <> ${exceptMediaItemId}` : undefined)).limit(1);
  return owner ?? null;
}

function readIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_WORK_RELEASES || value.some(id => typeof id !== "string")) {
    throw new MusicBrainzWorkError("invalid-music-work");
  }
  try {
    return [...new Set(value.map(validateMusicBrainzId))];
  } catch {
    throw new MusicBrainzWorkError("invalid-music-work");
  }
}

export async function prepareMusicBrainzWorkForm(formData: FormData, mediaType: string, mediaItemId?: number) {
  const serialized = formData.get("musicBrainzWork");
  if (typeof serialized !== "string" || !serialized) {
    if (!mediaItemId) return null;
    const [existing] = await db.select({ facts: mediaItemMetadata.facts }).from(mediaItemMetadata)
      .where(eq(mediaItemMetadata.mediaItemId, mediaItemId));
    if (existing?.facts.musicBrainzWork !== true) return null;
    if (mediaType !== "music") throw new MusicBrainzWorkError("invalid-music-work");
    return async () => {};
  }
  if (mediaType !== "music" || serialized.length > 10_000) throw new MusicBrainzWorkError("invalid-music-work");

  let input: { anchor?: unknown; include?: unknown; exclude?: unknown; refresh?: unknown } | null;
  try {
    input = JSON.parse(serialized);
  } catch {
    throw new MusicBrainzWorkError("invalid-music-work");
  }
  const [anchor] = readIds([input?.anchor]);
  const include = readIds(input?.include);
  const exclude = readIds(input?.exclude);
  const initial = mediaItemId ? await getMusicBrainzWorkReleases(mediaItemId) : [];
  const retained = new Set(initial.filter(row => !row.excluded).map(row => row.mbid));
  const evidence = new Map<string, { raw: MusicBrainzAlbum; startedAt: Date }>();
  const resolve = async (id: string, required: boolean) => {
    if (retained.has(id)) return id;
    const startedAt = new Date();
    const raw = await getMusicBrainzAlbum(id);
    if (!raw || !isOfficialMusicBrainzWorkRelease(raw)) {
      if (!required) return id;
      throw new MusicBrainzWorkError("invalid-music-work");
    }
    if (required) evidence.set(raw.id, { raw, startedAt });
    return raw.id;
  };
  const [anchorMbid, confirmed, excluded] = await Promise.all([
    resolve(anchor, true),
    Promise.all(include.map(id => resolve(id, true))),
    Promise.all(exclude.map(id => resolve(id, false))),
  ]).catch((error: unknown) => {
    if (error instanceof MusicBrainzWorkError) throw error;
    throw new MusicBrainzWorkError("music-work-unavailable");
  });
  const newIds = [...new Set([anchorMbid, ...confirmed].filter(id => !retained.has(id)))];
  const redirects = await getMusicBrainzReleaseGroupRedirects(newIds).catch(() => {
    throw new MusicBrainzWorkError("music-work-unavailable");
  });
  const retainedForCanonical = new Map(redirects.filter(row => retained.has(row.old_id)).map(row => [row.canonical_id, row.old_id]));
  const selected = [...new Set([anchorMbid, ...confirmed.map(id => retainedForCanonical.get(id) ?? id)])];
  if (selected.length > MAX_WORK_RELEASES || excluded.some(id => selected.includes(id))) {
    throw new MusicBrainzWorkError("invalid-music-work");
  }

  return async (tx: DbTransaction, id: number) => {
    const [existing] = await tx.select().from(mediaItemMetadata).where(eq(mediaItemMetadata.mediaItemId, id));
    if (existing?.sourceExternalId && (existing.facts.musicBrainzWork !== true || existing.sourceExternalId !== anchorMbid)) {
      throw new MusicBrainzWorkError("invalid-music-work");
    }
    const current = await getMusicBrainzWorkReleases(id, tx);
    if (retained.has(anchorMbid) && !include.length && !exclude.length && input?.refresh !== true) return;
    const previousOwner = await findMusicBrainzWorkOwner(redirects.map(row => row.old_id), tx, id);
    if (previousOwner) {
      const published = previousOwner.publicationStatus === "published";
      throw new MusicBrainzWorkError(published ? "music-work-conflict" : "music-work-pending", published ? previousOwner.code : undefined);
    }
    const pending = new Set(current.filter(row => !row.excluded).map(row => row.mbid));
    for (const mbid of excluded) pending.delete(mbid);
    for (const mbid of selected) pending.add(mbid);
    if (pending.size > MAX_WORK_RELEASES) throw new MusicBrainzWorkError("invalid-music-work");

    for (const mbid of excluded.sort()) {
      if (current.some(row => row.mbid === mbid && !row.excluded)) await removeWorkPart(tx, id, mbid);
      await tx.insert(musicBrainzWorkReleases).values({ mediaItemId: id, releaseGroupMbid: mbid, excluded: true })
        .onConflictDoUpdate({ target: [musicBrainzWorkReleases.mediaItemId, musicBrainzWorkReleases.releaseGroupMbid], set: { excluded: true } });
    }
    for (const mbid of selected.sort()) {
      const currentRelease = current.find(row => row.mbid === mbid);
      if (currentRelease && !currentRelease.excluded) continue;
      if (currentRelease) {
        await tx.delete(musicBrainzWorkReleases).where(and(eq(musicBrainzWorkReleases.mediaItemId, id), eq(musicBrainzWorkReleases.releaseGroupMbid, mbid)));
      }
      const rows = await tx.insert(musicBrainzWorkReleases).values({ mediaItemId: id, releaseGroupMbid: mbid })
        .onConflictDoNothing().returning();
      if (!rows.length) {
        const owner = await findMusicBrainzWorkOwner([mbid], tx);
        throw new MusicBrainzWorkError(owner?.publicationStatus === "published" ? "music-work-conflict" : "music-work-pending", owner?.publicationStatus === "published" ? owner.code : undefined);
      }
    }

    for (const mbid of selected) {
      const entry = evidence.get(mbid);
      if (entry) await upsertProviderSnapshot(tx, musicBrainzReleaseGroupSnapshot(entry.raw, entry.startedAt));
    }
    const source = { sourceProvider: "musicbrainz", sourceExternalId: anchorMbid, sourceUrl: `https://musicbrainz.org/release-group/${anchorMbid}` };
    await tx.insert(mediaItemMetadata).values({ mediaItemId: id, ...source, facts: { musicBrainzWork: true } })
      .onConflictDoUpdate({ target: mediaItemMetadata.mediaItemId, set: { ...source, facts: sql`${mediaItemMetadata.facts} || '{"musicBrainzWork":true}'::jsonb`, updatedAt: new Date() } });
    await createJobRun({
      type: MUSICBRAINZ_WORK_IMPORT_JOB, payload: { mediaItemId: id, anchorMbid }, source: "event",
      maxAttempts: 3, retryBaseSeconds: 60, retryMaxSeconds: 3600, timeoutSeconds: 300,
    }, new Date(), tx);
  };
}

async function removeWorkPart(tx: DbTransaction, id: number, mbid: string) {
  const [part] = await tx.select({ id: titleParts.id }).from(titleParts).where(and(
    eq(titleParts.mediaItemId, id), eq(titleParts.sourceProvider, "musicbrainz"), eq(titleParts.externalId, mbid),
  )).for("update");
  if (!part) return;
  const [rating] = await tx.select({ id: ratings.id }).from(ratings).where(and(eq(ratings.mediaItemId, id), eq(ratings.partId, part.id))).limit(1);
  const [review] = await tx.select({ id: contributions.id }).from(contributions).where(and(eq(contributions.primaryMediaItemId, id), eq(contributions.partId, part.id))).limit(1);
  if (rating || review) throw new MusicBrainzWorkError("music-work-protected-release");
  await tx.delete(providerPartSnapshotLinks).where(and(eq(providerPartSnapshotLinks.mediaItemId, id), eq(providerPartSnapshotLinks.partId, part.id)));
  await tx.delete(titleParts).where(eq(titleParts.id, part.id));
}
