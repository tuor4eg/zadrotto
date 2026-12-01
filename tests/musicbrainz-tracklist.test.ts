import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeMusicBrainzTracklist, parseMusicBrainzTracklistPayload, tracklistRetryDelay } from "@/lib/providers/musicbrainz-tracklist";
const id = "00000000-0000-0000-0000-000000000001", trackId = "00000000-0000-0000-0000-000000000002", recId = "00000000-0000-0000-0000-000000000003";
const credit = [{ name: "Credited name", artist: { id, name: "Canonical name" }, joinphrase: " feat. " }];
const track = { id: trackId, number: "A1", title: "Track title", position: 1, length: 123000, recording: { id: recId, length: 9999, "artist-credit": credit }, "artist-credit": credit };
const release = { id, title: "Edition", media: [{ position: 1, "track-count": 1, "track-offset": 0, tracks: [track] }] };
test("single selected edition preserves track and recording identities, labels and explicit credits", () => {
  assert.deepEqual(normalizeMusicBrainzTracklist(release, id), [{ trackMbid: trackId, recordingMbid: recId, disc: 1, position: 1, number: "A1", title: "Track title", durationMs: 123000, artistCredit: [{ artistMbid: id, name: "Credited name", joinPhrase: " feat. " }] }]);
});
test("all media, pregap and data tracks flatten in source disc order without duplicate MBIDs", () => {
  const pregap = { ...track, id: "00000000-0000-0000-0000-000000000004", position: 0, number: "0" };
  const data = { ...track, id: "00000000-0000-0000-0000-000000000005", position: 2, number: "Data" };
  const second = { ...track, id: "00000000-0000-0000-0000-000000000006", length: null, "artist-credit": undefined };
  const tracks = normalizeMusicBrainzTracklist({ ...release, media: [{ position: 2, "track-count": 1, tracks: [second] }, { ...release.media[0], pregap, "data-tracks": [data, data] }] }, id);
  assert.deepEqual(tracks.map(t => [t.disc,t.position,t.number]), [[1,0,"0"],[1,1,"A1"],[1,2,"Data"],[2,1,"A1"]]);
  assert.equal(tracks[3].durationMs, null, "recording duration must not replace unknown edition track duration");
  assert.equal(tracks[3].artistCredit[0].name, "Credited name");
});
test("confirmed empty releases differ from incomplete, wrong edition and malformed responses", () => {
  assert.deepEqual(normalizeMusicBrainzTracklist({ id, title: "Empty", media: [] }, id), []);
  assert.deepEqual(normalizeMusicBrainzTracklist({ id, title: "Empty medium", media: [{ position: 1, "track-count": 0 }] }, id), []);
  for (const bad of [null, {}, { ...release, id: recId }, { ...release, media: undefined }, { ...release, media: [{ position: 1, "track-count": 1 }] }, { ...release, media: [{ ...release.media[0], "track-offset": 1 }] }, { ...release, media: [{ ...release.media[0], tracks: [{ ...track, recording: undefined }] }] }]) assert.throws(() => normalizeMusicBrainzTracklist(bad, id));
});
test("conflicting duplicate tracks and missing credits cannot be saved as complete", () => {
  assert.throws(() => normalizeMusicBrainzTracklist({ ...release, media: [{ ...release.media[0], "data-tracks": [{ ...track, title: "Different" }] }] }, id));
  assert.throws(() => normalizeMusicBrainzTracklist({ ...release, media: [{ ...release.media[0], tracks: [{ ...track, "artist-credit": undefined, recording: { id: recId } }] }] }, id));
});
test("task payload and deferred retry bounds", () => {
  assert.deepEqual(parseMusicBrainzTracklistPayload({}), { limit: 25, maxAlbums: 100, maxRuntimeSeconds: 120 });
  for (const value of [null, [], { limit: 0 }, { limit: 201 }, { limit: 1.5 }, { unknown: true }, { maxAlbums: 0 }, { maxAlbums: 1001 }, { maxRuntimeSeconds: 9 }, { maxRuntimeSeconds: 241 }]) assert.throws(() => parseMusicBrainzTracklistPayload(value));
  assert.equal(tracklistRetryDelay(1,true),60); assert.equal(tracklistRetryDelay(2,true),120);
  assert.equal(tracklistRetryDelay(100,true),86400); assert.equal(tracklistRetryDelay(1,false),86400);
  assert.equal(tracklistRetryDelay(1,true,90000),90000);
});

test("duplicate audio rows and missing positive positions are incomplete, data-first media remain valid", () => {
  assert.throws(() => normalizeMusicBrainzTracklist({ ...release, media: [{ position: 1, "track-count": 2, tracks: [track, track] }] }, id));
  assert.throws(() => normalizeMusicBrainzTracklist({ ...release, media: [{ ...release.media[0], tracks: [{ ...track, position: 3 }] }] }, id));
  const data = { ...track, id: recId, position: 1 };
  const audio = { ...track, position: 2 };
  const tracks = normalizeMusicBrainzTracklist({ ...release, media: [{ position: 1, "track-count": 1, tracks: [audio], "data-tracks": [data] }] }, id);
  assert.deepEqual(tracks.map(track => track.position), [1,2]);
});
