import { and, eq, sql } from "drizzle-orm";
import { creatorRequestMediaItems, mediaItemMetadata, providerSnapshotLinks, providerSnapshots } from "@/db/schema";
import { CreatorRequestError } from "@/lib/creators/creator-request-error";
import { normalizeMusicBrainzCreatorProfile } from "@/lib/creators/musicbrainz-members";
import { prepareMusicBrainzSnapshotReferences } from "@/lib/providers/musicbrainz-service";
import { normalizeSearchText } from "@/lib/search/normalize";
import type { CreatorTransaction } from "./creators";

/** Only linked, hash-validated RAW is evidence; metadata facts and relation dates are not profiles. */
export async function getMusicBrainzCreatorProfile(tx: CreatorTransaction, requestId: number, externalId: string) {
  const sources = await tx.selectDistinct({ sourceExternalId: mediaItemMetadata.sourceExternalId, snapshotId: providerSnapshots.id, payloadHash: providerSnapshots.payloadHash })
    .from(creatorRequestMediaItems)
    .innerJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, creatorRequestMediaItems.mediaItemId))
    .innerJoin(providerSnapshotLinks, and(eq(providerSnapshotLinks.entityType, "media-item"), eq(providerSnapshotLinks.entityId, sql`${creatorRequestMediaItems.mediaItemId}::text`), eq(providerSnapshotLinks.purpose, "primary")))
    .innerJoin(providerSnapshots, and(eq(providerSnapshots.id, providerSnapshotLinks.snapshotId), eq(providerSnapshots.providerCode, "musicbrainz"), eq(providerSnapshots.externalId, mediaItemMetadata.sourceExternalId)))
    .where(and(eq(creatorRequestMediaItems.requestId, requestId), eq(mediaItemMetadata.sourceProvider, "musicbrainz")));
  const profiles = [];
  for (const source of sources) {
    if (!source.sourceExternalId) continue;
    const prepared = await prepareMusicBrainzSnapshotReferences(source.sourceExternalId, [{ id: source.snapshotId, payloadHash: source.payloadHash }], tx);
    const raw = prepared.raw;
    const evidence = [...(raw.id === externalId ? [raw] : []), ...(raw.creatorProfiles ?? []).filter(profile => profile.id === externalId)];
    for (const value of evidence) profiles.push(normalizeMusicBrainzCreatorProfile(value));
  }
  const profile = profiles[0];
  if (!profile || !profile.typeCode || profiles.some(value => !value.typeCode || value.typeCode !== profile.typeCode || normalizeSearchText(value.name) !== normalizeSearchText(profile.name))) {
    throw new CreatorRequestError("auto-skip", "Профиль MusicBrainz отсутствует или противоречив: требуется ручная проверка.");
  }
  return profile;
}
