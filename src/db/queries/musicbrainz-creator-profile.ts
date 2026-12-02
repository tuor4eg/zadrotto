import { and, eq, sql } from "drizzle-orm";
import { creatorRequestMediaItems, mediaItemMetadata, providerSnapshotLinks, providerSnapshots } from "@/db/schema";
import { CreatorRequestError } from "@/lib/creators/creator-request-error";
import { normalizeMusicBrainzCreatorProfile } from "@/lib/creators/musicbrainz-members";
import { prepareMusicBrainzSnapshotReferences } from "@/lib/providers/musicbrainz-service";
import { normalizeSearchText } from "@/lib/search/normalize";
import { snapshotHash } from "@/lib/providers/snapshot-values";
import type { MusicBrainzCreatorProfile } from "@/lib/providers/musicbrainz-adapter";
import { MUSICBRAINZ_WORK_CREATOR_PROFILES_METHOD, readWorkCreatorProfiles } from "./musicbrainz-work-creators";
import type { CreatorTransaction } from "./creators";

/** Profiles come from linked SQL evidence or the SQL catalog when the replica gains a missing artist. */
export async function getMusicBrainzCreatorProfile(tx: CreatorTransaction, requestId: number, externalId: string) {
  const sources = await tx.selectDistinct({ sourceExternalId: mediaItemMetadata.sourceExternalId, snapshotId: providerSnapshots.id, payloadHash: providerSnapshots.payloadHash })
    .from(creatorRequestMediaItems)
    .innerJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, creatorRequestMediaItems.mediaItemId))
    .innerJoin(providerSnapshotLinks, and(eq(providerSnapshotLinks.entityType, "media-item"), eq(providerSnapshotLinks.entityId, sql`${creatorRequestMediaItems.mediaItemId}::text`), eq(providerSnapshotLinks.purpose, "primary")))
    .innerJoin(providerSnapshots, and(eq(providerSnapshots.id, providerSnapshotLinks.snapshotId), eq(providerSnapshots.providerCode, "musicbrainz"), eq(providerSnapshots.externalId, mediaItemMetadata.sourceExternalId)))
    .where(and(eq(creatorRequestMediaItems.requestId, requestId), eq(mediaItemMetadata.sourceProvider, "musicbrainz"),
      sql`not (${mediaItemMetadata.facts} @> '{"musicBrainzWork":true}'::jsonb)`));
  const profiles = [];
  for (const source of sources) {
    if (!source.sourceExternalId) continue;
    const prepared = await prepareMusicBrainzSnapshotReferences(source.sourceExternalId, [{ id: source.snapshotId, payloadHash: source.payloadHash }], tx);
    const raw = prepared.raw;
    const evidence = [...(raw.id === externalId ? [raw] : []), ...(raw.creatorProfiles ?? []).filter(profile => profile.id === externalId)];
    for (const value of evidence) profiles.push(normalizeMusicBrainzCreatorProfile(value));
  }
  const workSources = await tx.selectDistinct({
    payload: providerSnapshots.payload, payloadHash: providerSnapshots.payloadHash,
  })
    .from(creatorRequestMediaItems)
    .innerJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, creatorRequestMediaItems.mediaItemId))
    .innerJoin(providerSnapshotLinks, and(eq(providerSnapshotLinks.entityType, "media-item"),
      eq(providerSnapshotLinks.entityId, sql`${creatorRequestMediaItems.mediaItemId}::text`), eq(providerSnapshotLinks.purpose, "dependency")))
    .innerJoin(providerSnapshots, and(eq(providerSnapshots.id, providerSnapshotLinks.snapshotId),
      eq(providerSnapshots.providerCode, "musicbrainz"), eq(providerSnapshots.resourceType, "release-group"),
      eq(providerSnapshots.apiMethod, MUSICBRAINZ_WORK_CREATOR_PROFILES_METHOD), eq(providerSnapshots.externalId, mediaItemMetadata.sourceExternalId)))
    .where(and(eq(creatorRequestMediaItems.requestId, requestId), eq(mediaItemMetadata.sourceProvider, "musicbrainz"),
      sql`${mediaItemMetadata.facts} @> '{"musicBrainzWork":true}'::jsonb`));
  let waitingForProfile = false;
  for (const { payload, payloadHash } of workSources) {
    if (!Array.isArray(payload) || snapshotHash(payload) !== payloadHash) continue;
    const evidence = (payload as MusicBrainzCreatorProfile[]).find(profile => profile?.id === externalId);
    if (evidence) profiles.push(normalizeMusicBrainzCreatorProfile(evidence));
    else waitingForProfile = true;
  }
  if (!profiles.length && waitingForProfile) {
    const [available] = await readWorkCreatorProfiles(tx, [externalId]);
    if (available) profiles.push(normalizeMusicBrainzCreatorProfile(available));
  }
  const profile = profiles[0];
  if (!profile || !profile.typeCode || profiles.some(value => !value.typeCode || value.typeCode !== profile.typeCode || normalizeSearchText(value.name) !== normalizeSearchText(profile.name))) {
    throw new CreatorRequestError("auto-skip", "Профиль MusicBrainz отсутствует или противоречив: требуется ручная проверка.");
  }
  return profile;
}
