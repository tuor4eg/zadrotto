import assert from "node:assert/strict";
import { test } from "node:test";
import { commonsTitleFromUrl, getMusicBrainzArtistPhotos } from "@/lib/providers/musicbrainz-photos";
const mbid = "d40791ac-7978-4cbb-845d-0bc203fb0dfd";
const input = { title: "Person", originalTitle: null, releaseYear: null, mediaType: "music" as const, titleSource: { provider: "musicbrainz" as const, externalId: mbid } };
const options = { candidateLimit: 1, tmdbResultScanLimit: 1, photoOnly: true };
const claim = (value: string) => [{ mainsnak: { datavalue: { value } } }];
function image(licensed = true) { return { url: "https://upload.wikimedia.org/person.jpg", thumburl: "https://upload.wikimedia.org/thumb.jpg", width: 800, height: 1000, descriptionurl: "https://commons.wikimedia.org/wiki/File:Person.jpg", extmetadata: { Artist: { value: "Photographer" }, LicenseUrl: { value: licensed ? "https://creativecommons.org/licenses/by-sa/4.0" : "https://evil.example/license" } } }; }
function fixture(links: string[], reply: (url: URL) => unknown) {
  const requests: URL[] = []; const writes: { key: string; ttl: number }[] = [];
  return { requests, writes, deps: { async links() { return { id: mbid, links: links.map(url => ({ url })) }; }, async getCache() { return null; }, async setCache(key: string, _value: string, ttl: number) { writes.push({ key, ttl }); }, async fetchJson(url: URL) { requests.push(url); return reply(url); } } };
}
const pages = (licensed = true) => ({ query: { pages: { "1": { pageid: 1, title: "File:Person.jpg", imageinfo: [image(licensed)] } } } });
test("Commons identity URLs reject spoofed hosts, credentials and injected titles", () => {
  assert.equal(commonsTitleFromUrl("https://commons.wikimedia.org/wiki/Category:Person_name"), "Category:Person name");
  assert.equal(commonsTitleFromUrl("https://commons.wikimedia.org/w/index.php?title=File%3APerson.jpg"), "File:Person.jpg");
  for (const url of ["http://commons.wikimedia.org/wiki/File:A.jpg", "https://commons.wikimedia.org.evil/wiki/File:A.jpg", "https://user@commons.wikimedia.org/wiki/File:A.jpg", "https://commons.wikimedia.org/wiki/File:A%7CFile:B", "https://commons.wikimedia.org/wiki/Special:Redirect/file/A.jpg"]) assert.equal(commonsTitleFromUrl(url), null);
});
test("P373 scans category pages until it finds a licensed image, without subcategory recursion", async () => {
  const f = fixture(["https://www.wikidata.org/wiki/Q1"], url => {
    if (url.searchParams.get("action") === "wbgetentities") return { entities: { Q1: { claims: { P373: claim("Person") } } } };
    if (url.searchParams.get("list") === "categorymembers") {
      assert.equal(url.searchParams.get("cmtype"), "file");
      if (!url.searchParams.has("cmcontinue")) return { query: { categorymembers: [{ title: "File:Bad.jpg" }] }, continue: { cmcontinue: "next" } };
      return { query: { categorymembers: [{ title: "File:Person.jpg" }] } };
    }
    return pages(url.searchParams.get("titles") !== "File:Bad.jpg");
  });
  const result = await getMusicBrainzArtistPhotos(input, options, f.deps);
  assert.equal(result[0].imageType, "photo"); assert.equal(result[0].attribution?.licenseName, "CC BY-SA 4.0");
  assert.equal(f.requests.filter(url => url.searchParams.get("list") === "categorymembers").length, 2);
  assert.match(f.writes[0].key, /v7:.*:portrait$/); assert.equal(f.writes[0].ttl, 86400);
});
test("direct MB Commons File and Category links use the fixed API and shared licensing checks", async () => {
  for (const resource of ["File:Person.jpg", "Category:Person"]) {
    const f = fixture([`https://commons.wikimedia.org/wiki/${resource}`], url => url.searchParams.get("list") === "categorymembers" ? { query: { categorymembers: [{ title: "File:Person.jpg" }] } } : pages());
    assert.equal((await getMusicBrainzArtistPhotos(input, options, f.deps)).length, 1);
    assert.ok(f.requests.every(url => url.hostname === "commons.wikimedia.org" && url.pathname === "/w/api.php"));
  }
});
test("P434 fallback verifies exact nondeprecated MBID before trusting P18", async () => {
  for (const valid of [false, true]) {
    const f = fixture([], url => {
      if (url.searchParams.get("list") === "search") { assert.equal(url.searchParams.get("srsearch"), `haswbstatement:P434=${mbid}`); return { query: { search: [{ title: "Q2" }] } }; }
      if (url.searchParams.get("action") === "wbgetentities") return { entities: { Q2: { claims: { P434: claim(valid ? mbid : "00000000-0000-0000-0000-000000000001"), P18: claim("Person.jpg") } } } };
      return pages();
    });
    assert.equal((await getMusicBrainzArtistPhotos(input, options, f.deps)).length, Number(valid));
    assert.equal(f.requests.some(url => url.hostname === "commons.wikimedia.org"), valid);
  }
});
test("a failed Wikidata link preserves direct Commons results; transient absence is not cached", async () => {
  const f = fixture(["https://www.wikidata.org/wiki/Q1", "https://commons.wikimedia.org/wiki/File:Person.jpg"], url => {
    if (url.hostname === "www.wikidata.org") throw new Error("timeout"); return pages();
  });
  assert.equal((await getMusicBrainzArtistPhotos(input, options, f.deps)).length, 1);
  const broken = fixture([], () => { throw new Error("429"); });
  await assert.rejects(getMusicBrainzArtistPhotos(input, options, broken.deps)); assert.equal(broken.writes.length, 0);
});
test("category scanning has a global 200-file budget and rejects unlicensed files", async () => {
  let scanned = 0;
  const f = fixture(["https://commons.wikimedia.org/wiki/Category:Person"], url => {
    if (url.searchParams.get("list") === "categorymembers") { scanned += 50; return { query: { categorymembers: Array.from({ length: 50 }, (_, i) => ({ title: `File:Bad${scanned + i}.jpg` })) }, continue: { cmcontinue: String(scanned) } }; }
    if (url.searchParams.get("list") === "search") return { query: { search: [] } };
    return pages(false);
  });
  assert.deepEqual(await getMusicBrainzArtistPhotos(input, options, f.deps), []); assert.equal(scanned, 200); assert.equal(f.writes[0].ttl, 3600);
});

test("name category fallback needs independently confirmed identity and preserves the proof", async () => {
  for (const birth of ["1973-03-19", "1974-03-19", null]) {
    const f = fixture([], url => {
      if (url.hostname === "www.wikidata.org" && url.searchParams.get("list") === "search") return { query: { search: [] } };
      if (url.hostname === "commons.wikimedia.org" && url.searchParams.get("list") === "search") {
        assert.equal(url.searchParams.get("srnamespace"), "14");
        if (url.searchParams.get("srsearch") === '"Александр Балунов"') return { query: { search: [{ title: "Category:Alexandr Balunov" }] } };
        return { query: { search: [] } };
      }
      if (url.searchParams.get("prop") === "pageprops") return { query: { pages: { "1": { ns: 14, title: "Category:Alexandr Balunov", pageprops: { wikibase_item: "Q1" } } } } };
      if (url.searchParams.get("action") === "wbgetentities") return { entities: { Q1: {
        labels: { ru: { value: "Александр Балунов" } }, claims: {
          P31: [{ mainsnak: { datavalue: { value: { id: "Q5" } } } }],
          P569: [{ mainsnak: { datavalue: { value: { time: "+1973-03-19T00:00:00Z", precision: 11, calendarmodel: "http://www.wikidata.org/entity/Q1985727" } } } }],
        },
      } } };
      if (url.searchParams.get("list") === "categorymembers") return { query: { categorymembers: [{ title: "File:Person.jpg" }] } };
      return pages();
    });
    const deps = { ...f.deps, async identity() { return { id: mbid, names: ["Александр «Балу» Балунов"], birthDate: birth, deathDate: null, discogsIds: [] }; } };
    const result = await getMusicBrainzArtistPhotos(input, options, deps);
    assert.equal(result.length, Number(birth === "1973-03-19"));
    if (result.length) {
      const proof = (result[0] as unknown as { identityEvidence: { method: string; wikidataId: string } }).identityEvidence;
      assert.equal(proof.method, "name-birth-date"); assert.equal(proof.wikidataId, "Q1");
    } else assert.ok(!f.requests.some(url => url.searchParams.get("list") === "categorymembers"));
  }
});

test("a Commons category item may confirm its single human P301 topic, but not a cycle", async () => {
  for (const topic of ["Q2", "Q1"]) {
    const f = fixture([], url => {
      if (url.hostname === "www.wikidata.org" && url.searchParams.get("list") === "search") return { query: { search: [] } };
      if (url.hostname === "commons.wikimedia.org" && url.searchParams.get("list") === "search") return { query: { search: [{ title: "Category:Person" }] } };
      if (url.searchParams.get("prop") === "pageprops") return { query: { pages: { "1": { ns: 14, title: "Category:Person", pageprops: { wikibase_item: "Q1" } } } } };
      if (url.searchParams.get("action") === "wbgetentities") {
        if (url.searchParams.get("ids") === "Q1") return { entities: { Q1: { claims: { P301: [{ mainsnak: { datavalue: { value: { id: topic } } } }] } } } };
        return { entities: { Q2: { claims: { P31: [{ mainsnak: { datavalue: { value: { id: "Q5" } } } }], P434: claim(mbid) } } } };
      }
      if (url.searchParams.get("list") === "categorymembers") return { query: { categorymembers: [{ title: "File:Person.jpg" }] } };
      return pages();
    });
    const result = await getMusicBrainzArtistPhotos(input, options, { ...f.deps, async identity() { return { id: mbid, names: ["Person"], birthDate: null, deathDate: null, discogsIds: [] }; } });
    assert.equal(result.length, Number(topic === "Q2"));
    if (topic === "Q1") assert.ok(!f.requests.some(url => url.searchParams.get("list") === "categorymembers"));
  }
});
