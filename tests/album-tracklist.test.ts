import assert from "node:assert/strict";
import test from "node:test";
import { formatTrackDuration, getAlbumTracklist } from "../src/lib/media/album-tracklist";

test("tracklist distinguishes pending, empty and sorted multi-disc data", () => {
  assert.equal(getAlbumTracklist({}), null);
  assert.deepEqual(getAlbumTracklist({ tracklist: [] }), []);
  const track = { trackMbid: "a", title: "Песня", number: "A1", disc: 2, position: 1, durationMs: null };
  assert.deepEqual(getAlbumTracklist({ tracklist: [track, { ...track, trackMbid: "b", disc: 1, position: 0, number: "0" }] })?.map(t => t.number), ["0", "A1"]);
});

test("durations use minutes and padded seconds and preserve unknown values", () => {
  assert.equal(formatTrackDuration(null), "—");
  assert.equal(formatTrackDuration(0), "0:00");
  assert.equal(formatTrackDuration(185999), "3:05");
  assert.equal(formatTrackDuration(3600000), "60:00");
});
