import assert from "node:assert/strict";
import test from "node:test";
import { isImportableMusicBrainzRelease } from "../src/lib/providers/musicbrainz-release-policy";

test("only official Album, EP and Single without secondary types belong in archive discography", () => {
  for (const primary_type of ["Album", "EP", "Single"]) {
    assert.equal(isImportableMusicBrainzRelease({ primary_type, has_official_release: true, secondary_types: [] }), true);
    for (const secondary_type of ["Live", "Compilation", "Interview", "Remix", "Soundtrack", "Audiobook"]) {
      assert.equal(isImportableMusicBrainzRelease({ primary_type, has_official_release: true, secondary_types: [secondary_type] }), false);
    }
  }
  for (const primary_type of ["Broadcast", "Other", null]) assert.equal(isImportableMusicBrainzRelease({ primary_type, has_official_release: true, secondary_types: [] }), false);
  for (const official of [false,null,undefined]) assert.equal(isImportableMusicBrainzRelease({ primary_type: "Album", has_official_release: official, secondary_types: [] }), false);
  assert.equal(isImportableMusicBrainzRelease({ primary_type: "Album", has_official_release: true }), false);
});
