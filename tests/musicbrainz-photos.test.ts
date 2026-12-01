import assert from "node:assert/strict";
import { test } from "node:test";
import { commonsPhotoCandidate, getMusicBrainzArtistPhotos, wikidataIdFromUrl } from "@/lib/providers/musicbrainz-photos";
const raw = { url: "https://upload.wikimedia.org/photo.jpg", thumburl: "https://upload.wikimedia.org/thumb.jpg", width: 1200, height: 800, descriptionurl: "https://commons.wikimedia.org/wiki/File:Photo.jpg", extmetadata: { Artist: { value: '<a href="evil">Author &amp; Friends</a>' }, LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0/" } } };
const input = { title: "Artist", originalTitle: null, mediaType: "music" as const, releaseYear: null, titleSource: { provider: "musicbrainz" as const, externalId: "83d91898-7763-47d7-b03b-b92132375c47" } };
const options = { candidateLimit: 5, tmdbResultScanLimit: 5 };
test("photo mapper preserves originals and strips metadata markup, requiring a recognized license and author", () => {
  const photo = commonsPhotoCandidate(raw, "Artist", "id");
  assert.equal(photo?.imageUrl, raw.url); assert.equal(photo?.thumbnailUrl, raw.thumburl);
  assert.equal(photo?.attribution?.author, "Author & Friends");
  assert.equal(commonsPhotoCandidate({ ...raw, extmetadata: { ...raw.extmetadata, Artist: { value: "" } } }, "a", "id"), null);
  assert.equal(commonsPhotoCandidate({ ...raw, extmetadata: { ...raw.extmetadata, LicenseUrl: { value: "https://evil.example/licenses/by-sa/4.0/" } } }, "a", "id"), null);
  assert.equal(commonsPhotoCandidate({ ...raw, url: "https://evil.example/image.jpg" }, "a", "id"), null);
});
test("Wikidata URL parsing rejects host spoofing and unsupported paths", () => {
  assert.equal(wikidataIdFromUrl("https://www.wikidata.org/wiki/Q123"), "Q123");
  assert.equal(wikidataIdFromUrl("https://www.wikidata.org.evil/wiki/Q123"), null);
  assert.equal(wikidataIdFromUrl("https://www.wikidata.org/wiki/Special:EntityData/Q123"), null);
});
test("resolver follows SQL links through P18 and caches successful and genuinely empty results", async () => {
  const requests: URL[] = []; const writes: number[] = [];
  const dependencies = { async links() { return { id: input.titleSource.externalId, links: [{ url: "https://www.wikidata.org/wiki/Q1" }] }; }, async getCache() { return null; }, async setCache(_key: string, _value: string, ttl: number) { writes.push(ttl); }, async fetchJson(url: URL) { requests.push(url); return url.hostname === "www.wikidata.org" ? { entities: { Q1: { claims: { P18: [{ mainsnak: { datavalue: { value: "Photo.jpg" } } }] } } } } : { query: { pages: { "1": { pageid: 1, imageinfo: [raw] } } } }; } };
  const photos = await getMusicBrainzArtistPhotos(input, options, dependencies);
  assert.equal(photos.length, 1); assert.equal(requests[1].searchParams.get("iiurlwidth"), "500"); assert.deepEqual(writes, [86400]);
  await getMusicBrainzArtistPhotos(input, options, { ...dependencies, async links() { return null; } }); assert.deepEqual(writes, [86400, 3600]);
});
test("transient API failures do not poison the negative cache", async () => {
  let cached = false;
  await assert.rejects(getMusicBrainzArtistPhotos(input, options, { async links() { return { id: "id", links: [{ url: "https://www.wikidata.org/wiki/Q1" }] }; }, async getCache() { return null; }, async setCache() { cached = true; }, async fetchJson() { throw new Error("429"); } }));
  assert.equal(cached, false);
});

test("Commons explicit public-domain metadata supports the current thumbnail host without inferring a missing license", () => {
  // Metadata shape returned for the Pink Floyd P18 image by Commons imageinfo.
  const metadata = {
    Artist: { value: "<span>Pink Floyd</span>" },
    License: { value: "pd" },
    Copyrighted: { value: "False" },
    LicenseShortName: { value: "Public domain" },
    AttributionRequired: { value: "false" },
  };
  const fixture = { ...raw, thumburl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4d/Pink_Floyd.jpg/500px-Pink_Floyd.jpg", extmetadata: metadata };
  const photo = commonsPhotoCandidate(fixture, "Pink Floyd", "pink-floyd");
  assert.equal(photo?.thumbnailUrl, fixture.thumburl);
  assert.equal(photo?.attribution?.licenseName, "Public domain");
  assert.equal(photo?.attribution?.licenseUrl, "https://commons.wikimedia.org/wiki/Commons:Licensing#Public_domain");
  assert.equal(commonsPhotoCandidate({ ...fixture, url: fixture.thumburl }, "Pink Floyd", "id"), null);
  assert.equal(commonsPhotoCandidate({ ...fixture, extmetadata: { Artist: metadata.Artist } }, "Pink Floyd", "id"), null);
  assert.equal(commonsPhotoCandidate({ ...fixture, extmetadata: { ...metadata, Copyrighted: { value: "True" } } }, "Pink Floyd", "id"), null);
  assert.equal(commonsPhotoCandidate({ ...fixture, thumburl: "https://thumb.wikimedia.org.evil/image.jpg" }, "Pink Floyd", "id"), null);
});

test("Creative Commons license URLs accept both trailing slash variants", () => {
  for (const [path, expectedName] of [
    ["licenses/by/2.0", "CC BY 2.0"],
    ["licenses/by-sa/4.0", "CC BY-SA 4.0"],
    ["publicdomain/zero/1.0", "CC0 1.0"],
    ["publicdomain/mark/1.0", "Public domain"],
  ]) {
    for (const suffix of ["", "/"]) {
      const licenseUrl = `https://creativecommons.org/${path}${suffix}`;
      const photo = commonsPhotoCandidate({
        ...raw,
        extmetadata: { ...raw.extmetadata, LicenseUrl: { value: licenseUrl } },
      }, "Король и Шут", "0944e98f-0b9f-4574-babc-7badf4cd0f74:Q476792");
      assert.equal(photo?.attribution?.licenseName, expectedName, licenseUrl);
      assert.equal(photo?.attribution?.licenseUrl, licenseUrl);
    }
  }
});

test("photo cache uses v5 for reads and writes", async () => {
  const expectedKey = `musicbrainz:artist-photos:v5:${input.titleSource.externalId}:limit:${options.candidateLimit}`;
  await getMusicBrainzArtistPhotos(input, options, {
    async links() { return null; },
    async getCache(key) { assert.equal(key, expectedKey); return null; },
    async setCache(key) { assert.equal(key, expectedKey); },
    async fetchJson() { throw new Error("No HTTP request expected"); },
  });
});

test("configured cover limit allows more than three Wikidata links and images", async () => {
  const photos = await getMusicBrainzArtistPhotos(input, { ...options, candidateLimit: 5 }, {
    async links() { return { id: input.titleSource.externalId, links: Array.from({ length: 5 }, (_, i) => ({ url: `https://www.wikidata.org/wiki/Q${i + 1}` })) }; },
    async getCache() { return null; },
    async setCache() {},
    async fetchJson(url) {
      if (url.hostname === "www.wikidata.org") {
        const id = url.searchParams.get("ids")!;
        return { entities: { [id]: { claims: { P18: [{ mainsnak: { datavalue: { value: id + ".jpg" } } }] } } } };
      }
      const file = url.searchParams.get("titles")!;
      return { query: { pages: { "1": { pageid: 1, imageinfo: [{ ...raw, url: `https://upload.wikimedia.org/${file}.jpg` }] } } } };
    },
  });
  assert.equal(photos.length, 5);

  let requested = 0;
  const many = await getMusicBrainzArtistPhotos(input, { ...options, candidateLimit: 5 }, {
    async links() { return { id: input.titleSource.externalId, links: [{ url: "https://www.wikidata.org/wiki/Q1" }] }; },
    async getCache() { return null; },
    async setCache() {},
    async fetchJson(url) {
      if (url.hostname === "www.wikidata.org") return { entities: { Q1: { claims: { P18: Array.from({ length: 8 }, (_, i) => ({ mainsnak: { datavalue: { value: `Photo${i}.jpg` } } })) } } } };
      const files = url.searchParams.get("titles")!.split("|");
      requested += files.length;
      return { query: { pages: Object.fromEntries(files.map((file, i) => [i, { pageid: i, imageinfo: [{ ...raw, url: `https://upload.wikimedia.org/${file}.jpg` }] }])) } };
    },
  });
  assert.equal(many.length, 5);
  assert.equal(requested, 5);
});

test("cached photos respect the current cover limit", async () => {
  const photo = commonsPhotoCandidate(raw, "Artist", "id")!;
  const photos = await getMusicBrainzArtistPhotos(input, { ...options, candidateLimit: 1 }, {
    async links() { throw new Error("Unexpected SQL query"); },
    async getCache() { return JSON.stringify([photo, { ...photo, id: "second" }]); },
    async setCache() {},
    async fetchJson() { throw new Error("Unexpected HTTP query"); },
  });
  assert.equal(photos.length, 1);
});

test("logos precede photos across Wikidata links within the shared cover limit", async () => {
  const claim = (name: string) => ({ mainsnak: { datavalue: { value: name } } });
  const run = (limit: number, validLogo: boolean) => getMusicBrainzArtistPhotos(input, { ...options, candidateLimit: limit }, {
    async links() { return { id: input.titleSource.externalId, links: [
      { url: "https://www.wikidata.org/wiki/Q1" }, { url: "https://www.wikidata.org/wiki/Q2" },
    ] }; },
    async getCache() { return null; },
    async setCache() {},
    async fetchJson(url) {
      if (url.hostname === "www.wikidata.org") {
        const id = url.searchParams.get("ids")!;
        const claims = id === "Q1" ? { P18: [claim("Photo.jpg")] } : { P154: [claim("Logo.png")] };
        return { entities: { [id]: { claims } } };
      }
      const files = url.searchParams.get("titles")!.split("|");
      return { query: { pages: Object.fromEntries(files.map((file, i) => [i, {
        pageid: i + 1,
        imageinfo: [{ ...raw, url: `https://upload.wikimedia.org/${file}`,
          extmetadata: file.includes("Logo") && !validLogo ? {} : raw.extmetadata }],
      }])) } };
    },
  });
  const both = await run(2, true);
  assert.deepEqual(both.map(photo => photo.imageUrl), [
    "https://upload.wikimedia.org/File:Logo.png", "https://upload.wikimedia.org/File:Photo.jpg",
  ]);
  assert.deepEqual(both.map(photo => photo.imageType), ["logo", "photo"]);
  assert.equal(both[0].attribution?.licenseName, "CC BY-SA 4.0");
  assert.deepEqual((await run(1, true)).map(photo => photo.imageUrl), ["https://upload.wikimedia.org/File:Logo.png"]);
  assert.deepEqual((await run(2, false)).map(photo => photo.imageUrl), ["https://upload.wikimedia.org/File:Photo.jpg"]);
});
