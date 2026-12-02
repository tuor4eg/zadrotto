import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { musicBrainzReleaseAuthors, musicBrainzReleaseGroupPerformers } from "../src/lib/providers/musicbrainz-work-authors";

const relationship = (type: string, id: string) => ({ type, artist: { id, name: type } });
const performance = (...relations: ReturnType<typeof relationship>[]) => ({ type: "performance", work: { relations } });

test("work authors qualify independently by artist and role across all tracks of one release", () => {
  const composer = randomUUID(), low = randomUUID(), releaseAuthor = randomUUID(), groupAuthor = randomUUID();
  const first = { id: randomUUID(), recording: { relations: [
    relationship("composer", composer), performance(relationship("composer", composer), relationship("lyricist", composer)),
    relationship("composer", low), performance(relationship("composer", low), relationship("arranger", low)),
  ] } };
  const second = { id: randomUUID(), recording: { relations: [
    performance(relationship("composer", composer), relationship("lyricist", composer), relationship("translator", low)),
    relationship("vocal", low),
  ] } };
  const raw = {
    relations: [relationship("librettist", releaseAuthor)],
    "release-group": { relations: [relationship("writer", groupAuthor)] },
    media: [
      { tracks: [first, second], "data-tracks": [{ id: randomUUID() }] },
      { tracks: [first, { id: randomUUID() }] },
    ],
  };
  assert.deepEqual(musicBrainzReleaseAuthors(raw).map(({ externalId, roleCode }) => [externalId, roleCode]), [
    [releaseAuthor, "librettist"], [groupAuthor, "music_writer"], [composer, "composer"], [composer, "lyricist"],
  ]);
});

test("empty credits are valid and Various Artists is filtered by MBID", () => {
  const realArtist = randomUUID();
  assert.deepEqual(musicBrainzReleaseGroupPerformers([
    { id: "89AD4AC3-39F7-470E-963A-56509C546377", name: "Translated display name" },
    { id: realArtist, name: "Real performer" },
  ]), [{ externalId: realArtist, roleCode: "musician", creditName: "Real performer" }]);
  assert.deepEqual(musicBrainzReleaseAuthors({ media: [{ tracks: [{ id: randomUUID() }] }] }), []);
  assert.equal(musicBrainzReleaseAuthors({ relations: [relationship("composer", realArtist)], media: [] }).length, 1);
});
