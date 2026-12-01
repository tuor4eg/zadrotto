import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import type { DbTransaction } from "@/db/transaction";
import { providerSnapshots } from "@/db/schema";
import { getProviderSnapshot, providerRequestStartedAt, saveProviderSnapshot } from "@/db/queries/provider-snapshots";
import type { TitleMetadataInput, TitleMetadataOptions } from "@/lib/covers/types";
import { describeMusicBrainzSource, normalizeMusicBrainzArtist, type MusicBrainzArtist } from "./musicbrainz-adapter";
import { getMusicBrainzArtist } from "./musicbrainz-sql";
import { snapshotHash, validateSnapshotReferences, type SnapshotReference } from "./snapshot-values";
import type { JSONValue } from "./types";
function normalize(payload: unknown) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
        throw new Error("INCOMPLETE_PROVIDER_SNAPSHOTS");
    const raw = payload as MusicBrainzArtist;
    if (typeof raw.id !== "string" || typeof raw.name !== "string" || ![raw.aliases, raw.genres, raw.links, raw.members].every(Array.isArray))
        throw new Error("INCOMPLETE_PROVIDER_SNAPSHOTS");
    return normalizeMusicBrainzArtist(raw);
}
export async function fetchMusicBrainzMetadata(input: TitleMetadataInput, options: TitleMetadataOptions) {
    if (input.provider !== "musicbrainz" || input.mediaType !== "music")
        throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    options.signal?.throwIfAborted();
    const descriptor = describeMusicBrainzSource(input.externalId);
    let primary = options.snapshotReuseAfter ? await getProviderSnapshot(descriptor) : null;
    if (!primary || primary.fetchedAt < options.snapshotReuseAfter!) {
        const requestStartedAt = await providerRequestStartedAt();
        const raw = await getMusicBrainzArtist(input.externalId);
        if (!raw)
            return null;
        options.signal?.throwIfAborted();
        const payload = JSON.parse(JSON.stringify(raw)) as JSONValue;
        normalize(payload);
        primary = await saveProviderSnapshot({ ...describeMusicBrainzSource(raw.id), payload, payloadHash: snapshotHash(payload), contentType: "application/json", requestStartedAt, fetchedAt: new Date() }, options.snapshotJobGuard);
    }
    if (snapshotHash(primary.payload) !== primary.payloadHash)
        throw new Error("PROVIDER_SNAPSHOT_CHANGED");
    return { ...normalize(primary.payload), snapshotReferences: [{ id: primary.id, payloadHash: primary.payloadHash }] };
}
export async function prepareMusicBrainzSnapshotReferences(externalId: string, refs: SnapshotReference[], executor: DbTransaction | typeof db = db) {
    if (!validateSnapshotReferences(refs) || refs.length !== 1)
        throw new Error("INVALID_PROVIDER_SNAPSHOT_REFERENCES");
    const [primary] = await executor.select().from(providerSnapshots).where(eq(providerSnapshots.id, refs[0].id));
    if (!primary || primary.payloadHash !== refs[0].payloadHash || snapshotHash(primary.payload) !== primary.payloadHash)
        throw new Error("PROVIDER_SNAPSHOT_CHANGED");
    const descriptor = describeMusicBrainzSource(externalId);
    if (primary.providerCode !== descriptor.providerCode || primary.resourceType !== descriptor.resourceType || primary.externalId !== descriptor.externalId || primary.apiMethod !== descriptor.apiMethod || primary.requestKey !== snapshotHash(descriptor.requestParams) || snapshotHash(primary.requestParams) !== snapshotHash(descriptor.requestParams))
        throw new Error("INVALID_PROVIDER_SNAPSHOT_REFERENCES");
    const projection = normalize(primary.payload);
    if (projection.externalId !== primary.externalId)
        throw new Error("INVALID_PROVIDER_SNAPSHOT_REFERENCES");
    return { primary, projection, raw: primary.payload as unknown as MusicBrainzArtist };
}
