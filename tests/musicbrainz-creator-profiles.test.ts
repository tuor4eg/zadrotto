import { normalizeMusicBrainzArtist } from "@/lib/providers/musicbrainz-adapter";
import test from "node:test";
import assert from "node:assert/strict";
import { musicBrainzCreatorReferences, normalizeMusicBrainzCreatorProfile, musicBrainzMemberSpecialties } from "@/lib/creators/musicbrainz-members";

test("MusicBrainz profiles normalize precise dates and stable Russian provider names", () => {
  const result = normalizeMusicBrainzCreatorProfile({ id: "p", name: "Artist", artist_type: "Person", begin_date: "1980-02", end_date: "2024-02-29", aliases: [
    { id: "b", name: "Я", locale: "ru", is_primary: false }, { id: "a", name: "Имя", locale: "ru", is_primary: true },
  ] });
  assert.equal(result.birthDate, "1980"); assert.equal(result.deathDate, "2024-02-29");
  assert.equal(result.nameRu, "Имя"); assert.equal(result.nameRuSource, "provider");
  for (const begin_date of ["0000", "2023-02-29", "1980-13", "2024-00-01"]) {
    assert.equal(normalizeMusicBrainzCreatorProfile({ id: "p", name: "P", artist_type: "Person", begin_date, aliases: [] }).birthDate, null);
  }
});

test("MusicBrainz group supplies only members and membership dates never become birth dates", () => {
  const raw = { id: "band", name: "Band", artist_type: "Group", begin_date: "1990", aliases: [], genres: [], links: [], members: [
    { id: "p", name: "Person", artist_type: "Person", begin_date: "1995", end_date: "2000", attributes: ["guitar", "unknown"] },
    { id: "p", name: "Person", attributes: ["backing vocals"] },
  ] };
  const refs = musicBrainzCreatorReferences(raw);
  assert.deepEqual(refs.map(ref => ref.externalId), ["p"]);
  assert.equal(normalizeMusicBrainzCreatorProfile(refs[0].profile!).birthDate, null);
  assert.deepEqual(musicBrainzMemberSpecialties(raw.members, "p"), ["guitar", "backing-vocals"]);
  const enriched = musicBrainzCreatorReferences({ ...raw, creatorProfiles: [{ id: "p", name: "Person", artist_type: "Person", begin_date: "1970", aliases: [] }] });
  assert.equal(normalizeMusicBrainzCreatorProfile(enriched[0].profile!).birthDate, "1970");
});

test("MusicBrainz personal main artist supplies its own profile and unknown types stay unclassified", () => {
  const raw = { id: "person", name: "Original", artist_type: "Person", begin_date: "1950-01-02", aliases: [{ id: "ru", name: "Имя", locale: "ru", is_primary: true }], genres: [], links: [], members: [] };
  const [reference] = musicBrainzCreatorReferences(raw);
  assert.deepEqual(normalizeMusicBrainzCreatorProfile(reference.profile!), {
    name: "Original", originalName: "Original", nameRu: "Имя", nameRuSource: "provider", typeCode: "person", birthDate: "1950-01-02", deathDate: null,
  });
  const unknown = normalizeMusicBrainzCreatorProfile({ ...raw, artist_type: "Other" });
  assert.equal(unknown.typeCode, null); assert.equal(unknown.birthDate, null);
});

test("membership flags do not imply an instrument or vocals", () => {
  assert.deepEqual(musicBrainzMemberSpecialties([
    { id: "person", name: "Person", attributes: ["original"] },
    { id: "person", name: "Person", attributes: [] },
  ], "person"), []);
});

test("artist metadata persists membership years beside normalized work without merging periods", () => {
  const raw = {
    id: "00000000-0000-0000-0000-000000000001", name: "Band", artist_type: "Group",
    aliases: [], links: [], genres: [], members: [
      { id: "person", name: "Person", begin_date: "1990-03", end_date: "2000-12-31", attributes: ["guitar"] },
      { id: "person", name: "Person", begin_date: "2005", end_date: null, attributes: ["vocals"] },
    ],
  };
  const metadata = normalizeMusicBrainzArtist(raw);
  assert.deepEqual(metadata.facts.musicianContributions, [{
    externalId: "person", work: ["guitar", "vocals"], periods: [
      { beginYear: 1990, endYear: 2000, work: ["guitar"] },
      { beginYear: 2005, endYear: null, work: ["vocals"] },
    ],
  }]);
});
