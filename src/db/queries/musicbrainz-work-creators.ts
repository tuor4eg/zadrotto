import { and, eq, sql } from "drizzle-orm";
import { musicBrainzWorkReleases, titleParts } from "@/db/schema";
import type { DbTransaction } from "@/db/transaction";
import { normalizeSearchText } from "@/lib/search/normalize";
import type { MusicBrainzCreatorReference } from "@/lib/creators/musicbrainz-members";
import { MUSICBRAINZ_RELEASE_RAW_VERSION } from "@/lib/providers/musicbrainz-adapter";
import { snapshotHash } from "@/lib/providers/snapshot-values";
import {
  musicBrainzReleaseGroupPerformers,
  musicBrainzWorkCreditKey,
  type MusicBrainzWorkCredit,
} from "@/lib/providers/musicbrainz-work-authors";
import type { JSONValue } from "@/lib/providers/types";
import { pruneEntryCreators } from "./creators";
import { syncMusicBrainzCreators } from "./musicbrainz-creators";
import { attachProviderSnapshots, upsertProviderSnapshot } from "./provider-snapshots";

export const MUSICBRAINZ_WORK_CREATOR_PROFILES_METHOD = "sql.work.creator-profiles";

export async function readWorkCreatorProfiles(tx: DbTransaction, ids: string[]) {
  const { getMusicBrainzDsn } = await import("./cover-settings");
  const { getMusicBrainzCreatorProfiles } = await import("@/lib/providers/musicbrainz-sql");
  // Use the active transaction to read credentials when the app pool is busy.
  const dsn = await getMusicBrainzDsn(tx);
  return getMusicBrainzCreatorProfiles(ids, dsn);
}

/** Call with the work locked, after applying changes to the confirmed parts. */
export async function syncMusicBrainzWorkCreators(tx: DbTransaction, mediaItemId: number, anchorMbid: string, options: { enqueueApproval?: boolean } = {}) {
  const parts = await tx.select({ facts: titleParts.facts }).from(titleParts)
    .innerJoin(musicBrainzWorkReleases, and(eq(musicBrainzWorkReleases.mediaItemId, titleParts.mediaItemId),
      eq(sql`${musicBrainzWorkReleases.releaseGroupMbid}::text`, titleParts.externalId), eq(musicBrainzWorkReleases.excluded, false)))
    .where(and(eq(titleParts.mediaItemId, mediaItemId), eq(titleParts.type, "album"), eq(titleParts.sourceProvider, "musicbrainz")))
    .orderBy(titleParts.id);
  const credits = new Map<string, MusicBrainzWorkCredit>();
  for (const { facts } of parts) {
    const currentEdition = typeof facts.releaseMbid === "string" && facts.releaseMbid.toLowerCase() === facts.tracklistReleaseMbid;
    const authors = currentEdition && facts.musicBrainzAuthorVersion === MUSICBRAINZ_RELEASE_RAW_VERSION
      && Array.isArray(facts.musicBrainzAuthorCredits) ? facts.musicBrainzAuthorCredits as MusicBrainzWorkCredit[] : [];
    for (const credit of [...musicBrainzReleaseGroupPerformers(facts.credits), ...authors]) {
      const key = musicBrainzWorkCreditKey(credit);
      if (!credits.get(key)?.creditName) credits.set(key, credit);
    }
  }

  const requestStartedAt = new Date();
  const profiles = credits.size ? await readWorkCreatorProfiles(tx, [...credits.values()].map(credit => credit.externalId)) : [];
  const profilesById = new Map(profiles.map(profile => [profile.id, profile]));
  const payload = JSON.parse(JSON.stringify(profiles)) as JSONValue;
  const snapshot = await upsertProviderSnapshot(tx, {
    providerCode: "musicbrainz", resourceType: "release-group", externalId: anchorMbid,
    apiMethod: MUSICBRAINZ_WORK_CREATOR_PROFILES_METHOD, requestParams: { version: 1 },
    payload, payloadHash: snapshotHash(payload), contentType: "application/json",
    requestStartedAt, fetchedAt: new Date(),
  });
  await attachProviderSnapshots(tx, { entityType: "media-item", entityId: String(mediaItemId) },
    [{ id: snapshot.id, payloadHash: snapshot.payloadHash, purpose: "dependency" }], { kind: "system" });

  const refs: MusicBrainzCreatorReference[] = [];
  for (const { externalId, roleCode, creditName } of credits.values()) {
    const profile = profilesById.get(externalId);
    // Keep an occurrence for a catalog entry that has yet to reach the SQL replica.
    const name = profile?.name ?? creditName;
    if (typeof name === "string" && normalizeSearchText(name)) refs.push({ externalId, roleCode, name, profile, position: refs.length });
  }
  const authorMbids = new Set(refs.filter(ref => ref.roleCode !== "musician").map(ref => ref.externalId));
  await syncMusicBrainzCreators(tx, mediaItemId, refs.filter(ref => ref.roleCode !== "musician" || !authorMbids.has(ref.externalId)), options);

  // Separate Artist MBIDs may resolve to the same creator. Manual author roles also take precedence.
  const removed = await tx.execute(sql`
    DELETE FROM entry_creator_sources AS source USING creator_roles AS role
    WHERE source.entry_id = ${mediaItemId} AND source.provider = 'musicbrainz'
      AND source.role_id = role.id AND role.code = 'musician'
      AND EXISTS (
        SELECT 1 FROM entry_creators AS author JOIN creator_roles AS author_role ON author_role.id = author.role_id
        WHERE author.entry_id = source.entry_id AND author.creator_id = source.creator_id
          AND author_role.code IN ('composer', 'lyricist', 'librettist', 'music_writer')
      )
    RETURNING source.creator_id
  `);
  if (removed.length) await pruneEntryCreators(tx, mediaItemId);
}
