import assert from "node:assert/strict";
import { test } from "node:test";
import { musicBrainzMemberReferences } from "@/lib/creators/musicbrainz-members";
import { normalizeMusicBrainzArtist } from "@/lib/providers/musicbrainz-adapter";

test("member periods remain in metadata while creator identity occurs once", () => {
  const id = "00000000-0000-0000-0000-000000000001";
  const members = [
    { id, name: "Member", begin_date: "2000", end_date: "2005", attributes: ["guitar"] },
    { id, name: "Member", begin_date: "2010", end_date: null, attributes: ["vocals"] },
  ];
  const artist = { id: "00000000-0000-0000-0000-000000000002", name: "Band", artist_type: "Group", aliases: [], genres: [], links: [], members };
  assert.deepEqual(musicBrainzMemberReferences(members), [{ externalId: id, name: "Member", roleCode: "musician", position: 0 }]);
  assert.deepEqual(normalizeMusicBrainzArtist(artist).facts.members, members);
  assert.deepEqual(musicBrainzMemberReferences([]), []);
});
