import assert from "node:assert/strict";
import { test } from "node:test";
import { musicBrainzSnapshotSource, describeMusicBrainzSource, describeMusicBrainzReleaseSource, normalizeMusicBrainzArtist, normalizeMusicBrainzAlbum, type MusicBrainzArtist, type MusicBrainzAlbum } from "@/lib/providers/musicbrainz-adapter";
const artistId = "83d91898-7763-47d7-b03b-b92132375c47";
const releaseId = "00000000-0000-0000-0000-000000000001";
const coverId = "00000000-0000-0000-0000-000000000002";
const artist: MusicBrainzArtist = { id: artistId, name: "Pink Floyd", artist_type: "Group", begin_date: "1965", aliases: [], genres: [], links: [], members: [{ id: releaseId, name: "Richard Wright", begin_date: "1965", end_date: "1979" }, { id: releaseId, name: "Richard Wright", begin_date: "1987", end_date: "2008" }] };
test("artist projection preserves membership periods and does not treat birth as first release", () => {
    const group = normalizeMusicBrainzArtist({ ...artist, aliases: [{ id: artistId, name: "ピンク・フロイド" }] });
    assert.deepEqual(group.fields?.aliases, []);
    assert.equal(group.fields?.originalTitle, "Pink Floyd");
    assert.equal(group.fields?.releaseYear, 1965);
    assert.deepEqual(group.facts.members, artist.members);
    assert.equal(group.facts.artistType, "Group");
    assert.equal(normalizeMusicBrainzArtist({ ...artist, artist_type: "Person" }).fields?.releaseYear, null);
    assert.equal("links" in group.facts, false);
});
test("album separates tracklist release from cover release and preserves partial dates and bigint", () => {
    const raw: MusicBrainzAlbum = { id: artistId, name: "Album", aliases: [], genres: [], credits: [{ id: artistId, name: "Artist", position: 0, join_phrase: " & " }, { id: coverId, name: "Other", position: 1 }], release_mbid: releaseId, cover_release_mbid: coverId, cover_id: "9999999999999999999", first_release_date: "1973-03", release_date: "1980", formats: null, track_count: 10, medium_count: 1, secondary_types: ["Live"] };
    const projection = normalizeMusicBrainzAlbum(raw);
    assert.equal(projection.releaseYear, 1973);
    assert.equal(projection.selectedRelease.releaseMbid, releaseId);
    assert.match(projection.coverUrl!, new RegExp(coverId));
    assert.equal(projection.facts.coverId, raw.cover_id);
    assert.deepEqual(projection.facts.credits, raw.credits);
    assert.equal(projection.selectedRelease.formats, null);
});
test("descriptors reject malformed identifiers and keep entity identities distinct", () => {
    assert.throws(() => describeMusicBrainzSource("not-an-id"));
    assert.equal(describeMusicBrainzSource(artistId.toUpperCase()).externalId, artistId);
    assert.equal(describeMusicBrainzSource(artistId).resourceType, "artist");
    assert.equal(describeMusicBrainzSource(artistId, "release-group").resourceType, "release-group");
    assert.equal(describeMusicBrainzReleaseSource(releaseId).resourceType, "release");
});

test("only distinct Russian aliases enrich artist names", () => {
    const result = normalizeMusicBrainzArtist({ ...artist, aliases: [
        { id: artistId, name: "Pink Floyd", locale: "ru" },
        { id: artistId, name: "Пинк Флойд", locale: "ru" },
        { id: artistId, name: " пинк флойд ", locale: "ru-RU" },
        { id: artistId, name: "ピンク・フロイド", locale: "ja" },
        { id: artistId, name: "The Pink Floyd", locale: "en" },
    ] });
    assert.deepEqual(result.fields?.aliases, ["Пинк Флойд"]);
});

test("music snapshot lookup uses the current artist or work anchor only", () => {
    assert.deepEqual(musicBrainzSnapshotSource("musicbrainz", artistId.toUpperCase(), false), describeMusicBrainzSource(artistId));
    assert.deepEqual(musicBrainzSnapshotSource("musicbrainz", releaseId, true), describeMusicBrainzSource(releaseId, "release-group"));
    assert.equal(musicBrainzSnapshotSource("tmdb", artistId, false), null);
    assert.equal(musicBrainzSnapshotSource("musicbrainz", null, true), null);
    assert.equal(musicBrainzSnapshotSource("musicbrainz", "invalid", false), null);
});
