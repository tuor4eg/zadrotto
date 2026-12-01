import assert from "node:assert/strict";
import test from "node:test";
import { formatMediaItemSummary } from "../src/lib/media/media-item-summary";
import { getVisibleMusicDiscography } from "../src/lib/media/music-discography-visibility";

const a = "11111111-1111-4111-8111-111111111111", b = "22222222-2222-4222-8222-222222222222";
const c = "33333333-3333-4333-8333-333333333333";
function part(id: number, primaryType: string, tracks?: unknown[]) {
  return { id, type: "album", facts: { primaryType, ...(tracks ? { tracklist: tracks } : {}) } };
}
const track = (recordingMbid: string | null, trackMbid = "different-track") => ({ recordingMbid, trackMbid });
const ids = (parts: ReturnType<typeof part>[]) => getVisibleMusicDiscography(parts).map(part => part.id);

test("always keeps albums and releases with missing or empty tracklists", () => {
  const parts = [part(1,"Album"),part(2,"Album",[]),part(3,"Album",[track(a)]),part(4,"EP"),part(5,"Single",[])];
  assert.deepEqual(ids(parts),[1,2,3,4,5]);
});
test("EP and Single are hidden only when every recording occurs on an album", () => {
  const parts = [part(1,"EP",[track(a)]),part(2,"Album",[track(a,"album-track"),track(b)]),part(3,"Single",[track(a,"single-track"),track(b)]),part(4,"EP",[track(a),track(c)]),part(5,"Single",[track(c)])];
  assert.deepEqual(ids(parts),[2,4,5]);
  assert.deepEqual(parts.map(part=>part.id),[1,2,3,4,5],"preserves input and stored identities");
});
test("unknown recording identity is conservative and other EPs never suppress a single", () => {
  assert.deepEqual(ids([part(1,"Album",[track(a)]),part(2,"Single",[track(null)]),part(3,"EP",[track(c)]),part(4,"Single",[track(c)]),part(5,"Single",[track(a),null])]),[1,2,3,4,5]);
  assert.deepEqual(ids([part(1,"Single",[track(a)])]),[1]);
});
test("ignores stale edition tracks and compares recording IDs case-insensitively", () => {
  const stale = { ...part(1,"Album",[track(a)]), facts: { primaryType:"Album", tracklist:[track(a)],releaseMbid:b,tracklistReleaseMbid:c } };
  assert.deepEqual(ids([stale,part(2,"Single",[track(a)])]),[1,2]);
  const uppercaseId="ABCDEF12-1111-4111-8111-111111111111";
  assert.deepEqual(ids([part(1,"Album",[track(uppercaseId)]),part(2,"Single",[track(uppercaseId.toLowerCase())])]),[1]);
});

test("compares against the union of all albums and keeps unrelated part types", () => {
  const parts = [part(1,"Album",[track(a)]),part(2,"Album",[track(b)]),part(3,"Single",[track(a),track(b)]),{ ...part(4,"Single",[track(a)]), type:"season" }];
  assert.deepEqual(ids(parts),[1,2,4]);
});


test("card count uses visible releases, while preview omits the count", () => {
  const visible = getVisibleMusicDiscography([part(1,"Album",[track(a)]),part(2,"Single",[track(a)]),part(3,"EP",[track(b)])]);
  const item = { mediaType:"music", mediaTypeLabel:"Музыка", releaseYear:1988 };
  assert.equal(formatMediaItemSummary({ ...item, metadataFacts:{ albumCount:visible.length } }),"Музыка · 1988 · 2 альбома");
  assert.equal(formatMediaItemSummary({ ...item, metadataFacts:{ albumCount:undefined } }),"Музыка · 1988");
});


test("Scorpions singles are redundant despite different Recording MBIDs on Blackout", () => {
  const scorpions = "c3cceeed-3332-4cf0-8c4c-bbde425147b6";
  const song = (title: string, recordingMbid: string, artistMbid = scorpions) => ({ title, recordingMbid, artistCredit:[{artistMbid,name:"Scorpions",joinPhrase:""}] });
  const parts = [
    part(2353,"Album",[song("No One Like You","94208726-6149-4c06-b422-8bdee023bf68"),song("You Give Me All I Need","d12a56de-feb2-491b-9a70-6618b1e5e081"),song("Now!","23b939aa-eee1-4181-ae78-f231e1914e5b")]),
    part(2351,"Single",[song("You Give Me All I Need","9b4abdd9-eca8-4925-a6b3-319da68a3d76"),song("No One Like You","c2fe011e-d660-4b35-84c7-e2d0745f141b")]),
    part(2352,"Single",[song("No One Like You","94208726-6149-4c06-b422-8bdee023bf68"),song("Now!","c70fbb04-50aa-4551-9f2c-de231ab06d8c")]),
  ];
  assert.deepEqual(ids(parts),[2353]);
});
test("song-name fallback requires known matching artists and preserves explicitly different versions", () => {
  const artist = "c3cceeed-3332-4cf0-8c4c-bbde425147b6";
  const song = (title: string, artistMbid = artist) => ({title,recordingMbid:b,artistCredit:[{artistMbid}]});
  const parts = [part(1,"Album",[{...song("Песня"),recordingMbid:a}]),
    part(2,"Single",[song("  ПЕСНЯ  ")]),
    part(3,"Single",[song("Песня (live)")]),
    part(4,"Single",[song("Песня (acoustic)")]),
    part(5,"Single",[song("Песня",c)]),
    part(6,"Single",[{title:"Песня",recordingMbid:b}]),
    part(7,"Single",[{title:"Песня",recordingMbid:b,artistCredit:[{artistMbid:artist},{name:"Unknown guest"}]}])];
  assert.deepEqual(ids(parts),[1,3,4,5,6,7]);
});
