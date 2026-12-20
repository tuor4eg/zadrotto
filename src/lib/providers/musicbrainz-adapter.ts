import { musicBrainzMemberContributions } from "@/lib/creators/musicbrainz-members";
import { normalizeSearchText } from "@/lib/search/normalize";
import type { MediaTitleMetadata } from "@/lib/covers/types";
import { snapshotHash } from "./snapshot-values";
import type { JSONValue, RawSnapshot, SnapshotDescriptor } from "./types";
export type MusicBrainzRow = {
    id: string;
    name: string | null;
    [key: string]: unknown;
};
export type MusicBrainzCreatorProfile = MusicBrainzRow & { aliases: MusicBrainzRow[] };
export type MusicBrainzArtist = MusicBrainzRow & {
    creatorProfiles?: MusicBrainzCreatorProfile[];
    aliases: MusicBrainzRow[];
    genres: MusicBrainzRow[];
    links: MusicBrainzRow[];
    members: MusicBrainzRow[];
};
export type MusicBrainzAlbum = MusicBrainzRow & {
    aliases: MusicBrainzRow[];
    genres: MusicBrainzRow[];
    credits: MusicBrainzRow[];
    release_mbid: string | null;
    cover_release_mbid: string | null;
    cover_id: string | null;
};
export type MusicBrainzAlbumSummary = Omit<MusicBrainzAlbum, "aliases" | "genres" | "credits"> & MusicBrainzRow;
export type MusicBrainzTrack = {
    disc: number;
    position: number;
    number: string;
    title: string;
    trackMbid: string;
    recordingMbid: string | null;
    durationMs: number | null;
    artistCredit: Array<{
        artistMbid: string;
        name: string;
        joinPhrase: string;
    }>;
};
export type MusicBrainzTracklistContract = {
    releaseGroupMbid: string;
    releaseMbid: string | null;
    coverReleaseMbid: string | null;
    trackCount: number | null;
    mediumCount: number | null;
    formats: string[] | null;
};
export function validateMusicBrainzId(id: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        throw new Error("INVALID_MUSICBRAINZ_ID");
    return id.toLowerCase();
}
export function musicBrainzSnapshotSource(provider: string | null | undefined, id: string | null | undefined, isWork: boolean) {
    if (provider !== "musicbrainz" || !id) return null;
    try {
        return describeMusicBrainzSource(id, isWork ? "release-group" : "artist");
    } catch (error) {
        if (error instanceof Error && error.message === "INVALID_MUSICBRAINZ_ID") return null;
        throw error;
    }
}
export function describeMusicBrainzSource(id: string, type: "artist" | "release-group" = "artist"): SnapshotDescriptor {
    return { providerCode: "musicbrainz", externalId: validateMusicBrainzId(id), resourceType: type, apiMethod: `sql.${type}.details`, requestParams: { version: 1 } };
}
function year(value: unknown) { return typeof value === "string" && /^\d{4}(?:-|$)/.test(value) ? Number(value.slice(0, 4)) : null; }
function validateRaw(raw: MusicBrainzRow, arrays: unknown[]) {
    if (!raw || typeof raw.id !== "string" || typeof raw.name !== "string" || !raw.name.trim() || !arrays.every(value => Array.isArray(value) && value.every(row => row && typeof row === "object" && !Array.isArray(row)))) throw new Error("INCOMPLETE_PROVIDER_SNAPSHOTS");
    for (const field of ["begin_date", "end_date", "first_release_date", "release_date"]) {
        const value = raw[field];
        if (value != null && (typeof value !== "string" || !/^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/.test(value))) throw new Error("INCOMPLETE_PROVIDER_SNAPSHOTS");
    }
}
export function normalizeMusicBrainzArtist(raw: MusicBrainzArtist): MediaTitleMetadata {
    validateRaw(raw, [raw?.aliases, raw?.genres, raw?.links, raw?.members]);
    const id = validateMusicBrainzId(raw.id);
    const usedNames = new Set([normalizeSearchText(raw.name ?? "")]);
    const aliases: string[] = [];
    for (const alias of raw.aliases) {
        if (typeof alias.locale !== "string" || !/^ru(?:[-_]|$)/i.test(alias.locale) ||
            typeof alias.name !== "string") continue;
        const name = alias.name.trim();
        const normalized = normalizeSearchText(name);
        if (!normalized || usedNames.has(normalized)) continue;
        usedNames.add(normalized);
        aliases.push(name);
    }
    return { provider: "musicbrainz", externalId: id, sourceUrl: `https://musicbrainz.org/artist/${id}`,
        fields: { title: raw.name, originalTitle: raw.name, aliases, releaseYear: raw.artist_type === "Group" ? year(raw.begin_date) : null },
        genreFacts: { genres: raw.genres.map(g => g.name), genreReferences: raw.genres.map(g => ({ id: g.id, name: g.name })) },
        facts: { artistType: raw.artist_type ?? null, country: raw.country ?? null, beginDate: raw.begin_date ?? null, endDate: raw.end_date ?? null, ended: raw.ended ?? null, members: raw.members, musicianContributions: musicBrainzMemberContributions(raw.members) } };
}
export function normalizeMusicBrainzAlbum(raw: MusicBrainzAlbum) {
    validateRaw(raw, [raw?.aliases, raw?.genres, raw?.credits]);
    const id = validateMusicBrainzId(raw.id);
    return { externalId: id, title: raw.name, releaseYear: year(raw.first_release_date), sourceUrl: `https://musicbrainz.org/release-group/${id}`,
        coverUrl: raw.cover_release_mbid ? `https://coverartarchive.org/release/${validateMusicBrainzId(raw.cover_release_mbid)}/front-500` : null,
        selectedRelease: { releaseGroupMbid: id, releaseMbid: raw.release_mbid, coverReleaseMbid: raw.cover_release_mbid, trackCount: typeof raw.track_count === "number" ? raw.track_count : null, mediumCount: typeof raw.medium_count === "number" ? raw.medium_count : null, formats: Array.isArray(raw.formats) ? raw.formats as string[] : null } satisfies MusicBrainzTracklistContract,
        facts: { releaseMbid: raw.release_mbid, mediumCount: raw.medium_count ?? null, artistCredit: raw.artist_credit ?? null, primaryType: raw.primary_type ?? null, secondaryTypes: raw.secondary_types ?? [], firstReleaseDate: raw.first_release_date ?? null, releaseDate: raw.release_date ?? null, releaseStatus: raw.release_status ?? null, credits: raw.credits, aliases: raw.aliases, genres: raw.genres, coverId: raw.cover_id } };
}
export function musicBrainzReleaseGroupSnapshot(raw: MusicBrainzAlbum, requestStartedAt: Date): RawSnapshot {
    const payload = JSON.parse(JSON.stringify(raw)) as JSONValue;
    return {
        ...describeMusicBrainzSource(raw.id, "release-group"), payload, payloadHash: snapshotHash(payload),
        contentType: "application/json", requestStartedAt, fetchedAt: new Date(),
    };
}
export const MUSICBRAINZ_RELEASE_RAW_VERSION = 2;
export const MUSICBRAINZ_RELEASE_INC = "recordings+artist-credits+release-groups+artist-rels+release-group-level-rels+recording-level-rels+work-rels+work-level-rels";

export function describeMusicBrainzReleaseSource(id: string): SnapshotDescriptor {
    return { providerCode: "musicbrainz", resourceType: "release", externalId: validateMusicBrainzId(id), apiMethod: "http.release.lookup", requestParams: { version: MUSICBRAINZ_RELEASE_RAW_VERSION, inc: MUSICBRAINZ_RELEASE_INC, fmt: "json" } };
}
