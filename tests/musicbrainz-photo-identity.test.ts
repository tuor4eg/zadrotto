import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmMusicBrainzPhotoIdentity as confirm, musicBrainzPhotoSearchNames, type MusicBrainzPhotoIdentity } from "@/lib/providers/musicbrainz-photo-identity";

const identity: MusicBrainzPhotoIdentity = {
  id: "a1111111-1111-4111-8111-111111111111", names: ["Peter Example", "Пётр Примеров"],
  birthDate: "1970-02-03", deathDate: "2020-04-05", discogsIds: ["123"],
};
const claim = (value: unknown, rank = "normal") => ({ rank, mainsnak: { datavalue: { value } } });
const date = (day: string, precision = 11, calendarmodel = "http://www.wikidata.org/entity/Q1985727") => ({ time: `+${day}T00:00:00Z`, precision, calendarmodel });
function entity(claims: Record<string, unknown> = {}, name = "Peter Example") {
  return { labels: { en: { value: name } }, claims: { P31: [claim({ id: "Q5" })], ...claims } };
}

test("a name alone and homonyms never prove identity", () => {
  assert.equal(confirm(identity, entity()), null);
  assert.equal(confirm(identity, entity({ P569: [claim(date("1971-02-03"))] })), null);
  assert.equal(confirm(identity, entity({ P569: [claim(date(identity.birthDate!))] }, "Peter Someone")), null);
  assert.equal(confirm(identity, entity({ P569: [claim(date(identity.birthDate!))] }, "Peter Example Jr")), null);
});

test("full Gregorian birthday with an exact normalized label or alias proves identity", () => {
  for (const name of [" PETER   EXAMPLE ", "петр  примеров", "Пётр Примеров"]) {
    assert.equal(confirm(identity, entity({ P569: [claim(date(identity.birthDate!))] }, name)), "name-birth-date");
  }
  assert.equal(confirm(identity, { ...entity({ P569: [claim(date(identity.birthDate!))] }, "Other"), aliases: { ru: [{ value: "ПЕТР ПРИМЕРОВ" }] } }), "name-birth-date");
});

test("partial birthday, precision and calendar cannot establish identity", () => {
  for (const value of [date("1970-00-00", 9), date("1970-02-00", 10), date("1970-02-03", 10), date("1970-02-03", 11, "http://www.wikidata.org/entity/Q1985786"), { time: "+1970-02-03T00:00:00Z", precision: 11 }]) {
    assert.equal(confirm(identity, entity({ P569: [claim(value)] })), null);
  }
  for (const birthDate of [null, "1970", "1970-02"]) {
    assert.equal(confirm({ ...identity, birthDate }, entity({ P569: [claim(date("1970-02-03"))] })), null);
  }
});

test("exact external IDs prove human identity without a name match", () => {
  assert.equal(confirm(identity, entity({ P434: [claim(identity.id.toUpperCase())] }, "Other")), "mbid");
  assert.equal(confirm(identity, entity({ P1953: [claim("123")] }, "Other")), "discogs");
  for (const P31 of [[], [claim({ id: "Q215380" })], [claim({ id: "Q5" }, "deprecated")]]) {
    assert.equal(confirm(identity, entity({ P31, P434: [claim(identity.id)] })), null);
  }
});

test("contradictory full dates reject even an exact external ID", () => {
  for (const property of ["P569", "P570"]) {
    assert.equal(confirm(identity, entity({ P434: [claim(identity.id)], [property]: [claim(date("1980-01-01"))] })), null);
  }
  assert.equal(confirm(identity, entity({ P569: [claim(date("1970-02-03")), claim(date("1971-02-03"))] })), null);
});

test("contradictory active external IDs reject every fallback", () => {
  assert.equal(confirm(identity, entity({ P434: [claim("other")], P1953: [claim("123")] })), null);
  assert.equal(confirm(identity, entity({ P1953: [claim("456")], P569: [claim(date("1970-02-03"))] })), null);
  assert.equal(confirm(identity, entity({ P434: [claim(identity.id)], P1953: [claim("456")] })), null);
  assert.equal(confirm(identity, entity({ P434: [claim(identity.id), claim("other")] })), null);
  assert.equal(confirm(identity, entity({ P1953: [claim("123"), claim("456")] })), null);
});

test("deprecated identifiers and dates neither prove nor contradict identity", () => {
  assert.equal(confirm(identity, entity({ P434: [claim(identity.id, "deprecated")] })), null);
  assert.equal(confirm(identity, entity({ P1953: [claim("123", "deprecated")] })), null);
  assert.equal(confirm(identity, entity({ P569: [claim(date("1970-02-03"), "deprecated")] })), null);
  assert.equal(confirm(identity, entity({ P434: [claim(identity.id), claim("other", "deprecated")], P1953: [claim("456", "deprecated")], P569: [claim(date("1980-01-01"), "deprecated")] })), "mbid");
});

test("malformed entities fail closed without throwing", () => {
  for (const value of [null, [], "person", {}, { claims: null }, { claims: { P31: [null, {}, { mainsnak: null }] } }, entity({ P434: [claim(123)], P569: [claim(null)] })]) {
    assert.equal(confirm(identity, value), null);
  }
});

test("search names normalize duplicates, trim and bound discovery", () => {
  assert.deepEqual(musicBrainzPhotoSearchNames([" Пётр Примеров ", "петр  примеров", "Peter Example", "PETER EXAMPLE", "", "ab", "x".repeat(201)]), ["Пётр Примеров", "Peter Example"]);
  assert.deepEqual(musicBrainzPhotoSearchNames(Array.from({ length: 12 }, (_, i) => `Artist ${i}`)), Array.from({ length: 8 }, (_, i) => `Artist ${i}`));
});

test("quoted nickname may be omitted only with independent birthday evidence", () => {
  const balunov = { ...identity, names: ["Александр «Балу» Балунов"], birthDate: "1973-03-19" };
  const candidate = { ...entity({ P569: [claim(date("1973-03-19"))] }, "Other"), aliases: { ru: [{ value: "Александр Балунов" }] } };
  assert.equal(confirm(balunov, candidate), "name-birth-date");
  assert.equal(confirm({ ...balunov, birthDate: null }, candidate), null);
  assert.equal(confirm(balunov, entity({}, "Александр Балунов")), null);
  assert.ok(musicBrainzPhotoSearchNames(balunov.names).includes("Александр Балунов"));
});

test("known partial date components can contradict even an exact MBID", () => {
  const candidate = entity({ P434: [claim(identity.id)], P569: [claim(date("1970-02-03"))], P570: [claim(date("2020-04-05"))] });
  for (const birthDate of ["1971", "1970-03"]) {
    assert.equal(confirm({ ...identity, birthDate }, candidate), null);
  }
  for (const deathDate of ["2021", "2020-05"]) {
    assert.equal(confirm({ ...identity, deathDate }, candidate), null);
  }
  assert.equal(confirm({ ...identity, birthDate: "1970", deathDate: "2020-04" }, candidate), "mbid");
});
