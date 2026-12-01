import assert from "node:assert/strict";
import { test } from "node:test";
import { fanartMusicCandidates, fanartTvProvider, getFanartMusicCandidates, getFanartMusicCandidateById, validateFanartCredentials, type FanartRuntime } from "@/lib/covers/providers/fanart-tv";
import { ProviderHttpError } from "@/lib/covers/providers/shared";
const mbid = "f4a31f0a-51dd-4fa7-986d-3095c40c5ed9";
const input = { title: "Nirvana", originalTitle: null, mediaType: "music" as const, releaseYear: null, titleSource: { provider: "musicbrainz" as const, externalId: mbid } };
const options = { candidateLimit: 1, tmdbResultScanLimit: 1, providerCredentials: { "fanart-tv": { apiKey: "secret" } } };
const image = (id: number, likes = "1") => ({ id: String(id), likes, url: `https://assets.fanart.tv/fanart/music/${mbid}/artist-${id}.png`, width: "800", height: "310", copyright: "Rights holder", copyright_link: "https://example.com/source" });
const data = { mbid_id: mbid, hdmusiclogo: [image(3), image(2, "5"), image(1, "5")], artistthumb: [image(4)] };
function dependencies(response: () => Response) {
  const cache = new Map<string, string>(); const writes: number[] = []; let requests = 0;
  const runtime: FanartRuntime = { async fetch(url, init) { requests++; assert.equal(new URL(String(url)).searchParams.get("source"), "musicbrainz"); assert.equal(new Headers(init?.headers).get("api-key"), "secret"); assert.equal(new URL(String(url)).searchParams.has("api_key"), false); return response(); }, async getCache(key) { return cache.get(key) ?? null; }, async setCache(key, value, ttl) { cache.set(key, value); writes.push(ttl); } };
  return { runtime, writes, requests: () => requests };
}
test("music mapper prioritizes logos, orders likes and IDs, uses official preview paths and preserves rights separately", () => {
  const candidates = fanartMusicCandidates(data, mbid, "Nirvana");
  assert.deepEqual(candidates.map(candidate => candidate.id), [1, 2, 3].map(id => `music:${mbid}:hdmusiclogo:${id}`).concat(`music:${mbid}:artistthumb:4`));
  assert.deepEqual(candidates.map(candidate => candidate.imageType), ["logo", "logo", "logo", "photo"]);
  assert.equal(candidates[0].thumbnailUrl, image(1).url.replace("/fanart/", "/preview/"));
  assert.equal(fanartMusicCandidates({ hdmusiclogo: [{ ...image(8), copyright: undefined }] }, mbid, "")[0].attribution?.copyright, "Unknown");
  assert.equal(candidates[0].attribution?.author, ""); assert.equal(candidates[0].attribution?.licenseName, "");
  assert.equal(candidates[0].attribution?.copyright, "Rights holder"); assert.equal(candidates[0].width, 800); assert.equal(candidates[0].attribution?.sourceLink, "https://example.com/source");
  assert.equal(fanartMusicCandidates({ hdmusiclogo: [{ ...image(1), url: "https://assets.fanart.tv.evil/fanart/x.png" }, { ...image(2), url: "http://assets.fanart.tv/fanart/x.png" }] }, mbid, "").length, 0);
});
test("cache stores full response independent of limit and deduplicates concurrent requests", async () => {
  const dep = dependencies(() => Response.json(data));
  const [one, many] = await Promise.all([getFanartMusicCandidates(input, options, dep.runtime), getFanartMusicCandidates(input, { ...options, candidateLimit: 10 }, dep.runtime)]);
  assert.equal(one.length, 1); assert.equal(many.length, 4); assert.equal(dep.requests(), 1); assert.deepEqual(dep.writes, [86400]);
  const restored = await getFanartMusicCandidateById(many[3].id, options, dep.runtime); assert.equal(restored?.imageUrl, many[3].imageUrl); assert.equal(dep.requests(), 1);
  await getFanartMusicCandidates(input, { ...options, bypassCache: true }, dep.runtime); assert.equal(dep.requests(), 2);
});
test("404 and verified empty artist responses receive short negative cache", async () => {
  for (const response of [() => new Response(null, { status: 404 }), () => Response.json({ mbid_id: mbid })]) {
    const dep = dependencies(response); assert.deepEqual(await getFanartMusicCandidates(input, options, dep.runtime), []); assert.deepEqual(dep.writes, [3600]);
  }
});
test("HTTP errors preserve rate-limit delay and malformed/oversize responses never enter cache", async () => {
  const dep = dependencies(() => new Response(null, { status: 429, headers: { "retry-after": "75" } }));
  await assert.rejects(getFanartMusicCandidates(input, options, dep.runtime), error => error instanceof ProviderHttpError && error.status === 429 && error.retryAfterSeconds === 75); assert.deepEqual(dep.writes, []);
  for (const response of [() => Response.json({ error: "failure" }), () => Response.json({ mbid_id: "wrong" }), () => Response.json({ mbid_id: mbid, hdmusiclogo: "bad" }), () => new Response("x".repeat(2 * 1024 * 1024 + 1))]) {
    const broken = dependencies(response); await assert.rejects(getFanartMusicCandidates(input, options, broken.runtime)); assert.deepEqual(broken.writes, []);
  }
});
test("unsupported sources do no work and credentials are validated without cache", async () => {
  const dep = dependencies(() => new Response(null, { status: 401 }));
  assert.equal(fanartTvProvider.supportsTitleSource({ provider: "musicbrainz", mediaType: "music", externalId: mbid }), true);
  assert.deepEqual(await getFanartMusicCandidates({ ...input, mediaType: "film" }, options, dep.runtime), []); assert.equal(dep.requests(), 0);
  assert.deepEqual(await validateFanartCredentials("secret", dep.runtime), { ok: false, error: "invalid-credentials" }); assert.deepEqual(dep.writes, []);
});
