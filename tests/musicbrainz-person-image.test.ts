import assert from "node:assert/strict";
import { test } from "node:test";
import { commonsPhotoCandidate, getMusicBrainzArtistPhotos } from "@/lib/providers/musicbrainz-photos";
import { parseMusicBrainzPersonImage } from "@/lib/creators/musicbrainz-person-image";
import { creatorImageCandidates } from "@/lib/creators/image-policy";
import { creatorProfileDescriptor, creatorProfileTargetFromBinding, parseCreatorProfileTarget } from "@/lib/providers/creator-profile-targets";
import { fetchCreatorProfileRaw } from "@/lib/providers/creator-profile-fetch";
import type { JSONValue } from "@/lib/providers/types";
const id = "0944e98f-0b9f-4574-babc-7badf4cd0f74";
const raw = { url: "https://upload.wikimedia.org/person.jpg", thumburl: "https://upload.wikimedia.org/thumb.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Person.jpg", width: 600, height: 800, extmetadata: { Artist: { value: "Photographer" }, LicenseUrl: { value: "https://creativecommons.org/licenses/by/2.0" } } };
const photo = { ...commonsPhotoCandidate(raw, "Person", id)!, imageType: "photo" as const };
const payload = { id, name: "Person", photos: [photo] } as unknown as JSONValue;
const target = { provider: "musicbrainz", resourceType: "artist", externalId: id } as const;
test("MusicBrainz portraits use exact MBID bindings and their own snapshot descriptor", () => {
  const binding = { id: 1, provider: "musicbrainz", externalCreatorId: id };
  assert.deepEqual(creatorProfileTargetFromBinding(binding), target);
  assert.equal(creatorProfileDescriptor(target).apiMethod, "artist.photo");
  assert.equal(creatorImageCandidates("person", [binding]).find(row => row.kind.provider === "musicbrainz")?.target?.externalId, id);
  assert.ok(creatorImageCandidates("collective", [binding]).every(row => row.target === null));
  for (const externalId of ["1", `artist:${id}`, `${id}/`, "https://evil.example"]) assert.throws(() => parseCreatorProfileTarget({ ...target, externalId }));
});
test("saved portrait evidence preserves attribution and rejects unsafe or mismatched images", () => {
  const result = parseMusicBrainzPersonImage(payload, id);
  assert.deepEqual(result.urls, [raw.url]);
  assert.equal(result.attribution?.author, "Photographer");
  assert.equal(result.attribution?.licenseUrl, raw.extmetadata.LicenseUrl.value);
  assert.equal(parseMusicBrainzPersonImage({ id, name: "Person", photos: [] }, id).urls.length, 0);
  assert.throws(() => parseMusicBrainzPersonImage(payload, "00000000-0000-0000-0000-000000000001"));
  assert.throws(() => parseMusicBrainzPersonImage({ id, name: "Person", photos: [null] }, id));
  for (const invalid of [{ ...photo, imageUrl: "https://evil.example/photo.jpg" }, { ...photo, imageType: "logo" }, { ...photo, attribution: undefined }, { ...photo, attribution: { ...photo.attribution, licenseUrl: "https://evil.example/license" } }]) {
    assert.throws(() => parseMusicBrainzPersonImage({ id, name: "Person", photos: [invalid] } as unknown as JSONValue, id));
  }
});
test("creator profile requests P18 only through the existing resolver", async () => {
  const result = await fetchCreatorProfileRaw(target, { signal: new AbortController().signal, credentials: undefined,
    requestStartedAt: async () => new Date(0), musicbrainzPhotos: async (input, options) => {
      assert.equal(input.titleSource?.externalId, id); assert.equal(options.photoOnly, true); assert.equal(options.candidateLimit, 1); return [photo];
    } });
  assert.deepEqual(result.payload, { id, name: id, photos: [photo] });
});
test("P18-only resolution ignores logos and isolates success and negative caches", async () => {
  const input = { title: "Person", originalTitle: null, releaseYear: null, mediaType: "music" as const, titleSource: { provider: "musicbrainz" as const, externalId: id } };
  const cache = new Map<string, string>(); const writes: number[] = []; const titles: string[] = [];
  const dependencies = { async links() { return { id, links: [{ url: "https://www.wikidata.org/wiki/Q1" }] }; }, async getCache(key: string) { assert.match(key, /:portrait$/); return cache.get(key) ?? null; }, async setCache(key: string, value: string, ttl: number) { cache.set(key, value); writes.push(ttl); }, async fetchJson(url: URL) {
    if (url.searchParams.get("list") === "search") return { query: { search: [] } };
    if (url.hostname === "www.wikidata.org") return { entities: { Q1: { claims: { P154: [{ mainsnak: { datavalue: { value: "Logo.png" } } }], P18: [{ mainsnak: { datavalue: { value: "Person.jpg" } } }] } } } };
    titles.push(url.searchParams.get("titles")!); return { query: { pages: { "1": { pageid: 1, imageinfo: [raw] } } } };
  } };
  const options = { candidateLimit: 1, tmdbResultScanLimit: 1, photoOnly: true };
  assert.equal((await getMusicBrainzArtistPhotos(input, options, dependencies))[0].imageType, "photo");
  await getMusicBrainzArtistPhotos(input, options, dependencies);
  assert.deepEqual(titles, ["File:Person.jpg"]); assert.deepEqual(writes, [86400]);
  cache.clear();
  const noLinks = { ...dependencies, async links() { return null; } };
  assert.deepEqual(await getMusicBrainzArtistPhotos(input, options, noLinks), []);
  assert.deepEqual(await getMusicBrainzArtistPhotos(input, options, noLinks), []);
  assert.deepEqual(writes, [86400, 3600]);
  cache.clear();
  await assert.rejects(getMusicBrainzArtistPhotos(input, options, { ...dependencies, async fetchJson() { throw new Error("timeout"); } }));
  assert.equal(cache.size, 0);
});
