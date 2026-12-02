import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMusicBrainzCaaSourceUrl, fetchMusicBrainzCaaImage, fetchMusicBrainzCaaMetadata, isSafeMusicBrainzCaaUrl, parseMusicBrainzCaaSource, selectMusicBrainzCaaImage } from "@/lib/covers/musicbrainz-caa";
import { verifyCoverCandidateToken } from "@/lib/covers/candidates";
import { getMusicBrainzWorkCover } from "@/lib/covers/musicbrainz-work-cover";
import { titlePartPosterHandler } from "@/lib/media/title-part-poster-job";

const mbid = "83d91898-7763-47d7-b03b-b92132375c47";
const metadataUrl = `https://coverartarchive.org/release/${mbid}`;
const archiveUrl = `https://archive.org/download/mbid-${mbid}/mbid-${mbid}-123.jpg`;
const source = { provider: "musicbrainz" as const, releaseMbid: mbid, artistMbid: mbid, mediaItemId: 1, coverId: "123" };
const json = { images: [{ id: 124, front: true, image: archiveUrl }, { id: "123", front: false, image: archiveUrl.replace("123.jpg", "124.jpg") }] };
const fetcher = (run: (url: string, init?: RequestInit) => Response | Promise<Response>) => (async (url, init) => run(String(url), init)) as typeof fetch;

test("CAA source identity includes exact cover and legacy TMDB payload remains valid", () => {
  assert.equal(buildMusicBrainzCaaSourceUrl(source), `${metadataUrl}?coverId=123`);
  assert.equal(buildMusicBrainzCaaSourceUrl(mbid, null), metadataUrl);
  const payload = { partId: 1, imageUrl: buildMusicBrainzCaaSourceUrl(source), source };
  assert.deepEqual(titlePartPosterHandler.parsePayload(payload), payload);
  assert.deepEqual(titlePartPosterHandler.parsePayload({ partId: 1, imageUrl: "https://image.tmdb.org/t/p/w500/image.jpg" }), { partId: 1, imageUrl: "https://image.tmdb.org/t/p/w500/image.jpg" });
  assert.throws(() => titlePartPosterHandler.parsePayload({ ...payload, imageUrl: metadataUrl }));
  assert.equal(parseMusicBrainzCaaSource({ ...source, artistMbid: "bad" }), null);
  const { artistMbid, ...releaseSource } = source;
  const workSource = { ...releaseSource, workMbid: artistMbid };
  assert.deepEqual(titlePartPosterHandler.parsePayload({ ...payload, source: workSource }).source, workSource);
  assert.equal(parseMusicBrainzCaaSource({ ...workSource, artistMbid }), null);
  assert.throws(() => titlePartPosterHandler.parsePayload({ ...payload, source: { ...source, extra: true } }));
});
test("work cover candidates preserve the release and exact cover IDs in the signed selection", t => {
  const previous = process.env.COVER_CANDIDATE_SECRET;
  process.env.COVER_CANDIDATE_SECRET = "test-musicbrainz-cover-secret";
  t.after(() => {
    if (previous === undefined) delete process.env.COVER_CANDIDATE_SECRET;
    else process.env.COVER_CANDIDATE_SECRET = previous;
  });
  const candidate = getMusicBrainzWorkCover(`${metadataUrl}?coverId=9007199254740993`, "Акт I");
  assert.ok(candidate);
  assert.equal(candidate.imageUrl, `${metadataUrl}/9007199254740993`);
  assert.equal(verifyCoverCandidateToken(candidate.token)?.id, `caa:${mbid}:9007199254740993`);
  assert.equal(getMusicBrainzWorkCover(metadataUrl, "Акт I")?.imageUrl, `${metadataUrl}/front`);
  assert.equal(getMusicBrainzWorkCover(`${metadataUrl}?coverId=bad`, "Акт I"), null);
  assert.equal(getMusicBrainzWorkCover(metadataUrl.replace("coverartarchive.org", "example.org"), "Акт I"), null);
});

test("exact cover ID never falls back to front; front preference and unsafe metadata links", () => {
  assert.equal(selectMusicBrainzCaaImage(json, "123"), json.images[1].image);
  assert.equal(selectMusicBrainzCaaImage(json, "999"), null);
  assert.equal(selectMusicBrainzCaaImage(json, null), archiveUrl);
  assert.equal(selectMusicBrainzCaaImage({ images: [] }, null), null);
  assert.throws(() => selectMusicBrainzCaaImage({ images: [{ front: true, image: "http://archive.org/download/x" }] }, null));
});
test("metadata stays RAW and request excludes cover identity query", async () => {
  const calls: string[] = [];
  const result = await fetchMusicBrainzCaaMetadata(mbid, { fetch: fetcher((url, init) => { calls.push(url); assert.equal(init?.redirect, "manual"); return Response.json(json); }) });
  assert.deepEqual(result, json);
  assert.deepEqual(calls, [metadataUrl]);
});
test("CAA accepts legitimate Archive CDN redirects and checks every hop", async () => {
  const cdn = `https://ia800123.us.archive.org/30/items/mbid-${mbid}/cover.jpg`;
  assert.equal(isSafeMusicBrainzCaaUrl(cdn), true);
  for (const url of ["http://archive.org/download/x", "https://archive.org.evil.test/download/x", "https://user:pass@archive.org/download/x", "https://archive.org:444/download/x", "https://127.0.0.1/download/x", "https://archive.org/services/proxy?url=x"]) assert.equal(isSafeMusicBrainzCaaUrl(url), false, url);
  const result = await fetchMusicBrainzCaaImage(archiveUrl, { fetch: fetcher(url => url === archiveUrl ? new Response(null, { status: 302, headers: { location: cdn } }) : new Response(Buffer.from("original"), { headers: { "content-type": "image/jpeg" } })) });
  assert.equal(result?.body.toString(), "original");
  let requests = 0;
  await assert.rejects(fetchMusicBrainzCaaImage(archiveUrl, { fetch: fetcher(() => { requests++; return new Response(null, { status: 302, headers: { location: "https://evil.test/x" } }); }) }), { code: "caa-unsafe-url", retryable: false });
  assert.equal(requests, 1);
});
test("redirect cap, terminal 404, retryable status and timeout classification", async () => {
  let count = 0;
  await assert.rejects(fetchMusicBrainzCaaImage(archiveUrl, { fetch: fetcher(() => { count++; return new Response(null, { status: 302, headers: { location: archiveUrl } }); }) }), { code: "caa-redirect-limit", retryable: false });
  assert.equal(count, 6);
  assert.equal(await fetchMusicBrainzCaaImage(archiveUrl, { fetch: fetcher(() => new Response(null, { status: 404 })) }), null);
  assert.equal(await fetchMusicBrainzCaaMetadata(mbid, { fetch: fetcher(() => new Response(null, { status: 404 })) }), null);
  for (const status of [429, 500, 503]) await assert.rejects(fetchMusicBrainzCaaMetadata(mbid, { fetch: fetcher(() => new Response(null, { status })) }), { retryable: true });
  await assert.rejects(fetchMusicBrainzCaaMetadata(mbid, { fetch: fetcher(() => { throw new DOMException("timeout", "TimeoutError"); }) }), { retryable: true });
});
test("CAA enforces MIME and streamed/declared 5MB caps", async () => {
  await assert.rejects(fetchMusicBrainzCaaImage(archiveUrl, { fetch: fetcher(() => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } })) }), { code: "caa-image-type", retryable: false });
  for (const headers of [{ "content-length": String(6 * 1024 * 1024) }, {}]) {
    await assert.rejects(fetchMusicBrainzCaaImage(archiveUrl, { fetch: fetcher(() => new Response(Buffer.alloc(5 * 1024 * 1024 + 1), { headers: { "content-type": "image/png", ...headers } })) }), { code: "caa-too-large", retryable: false });
  }
});

test("historical CAA HTTP JSON image upgrades exact origin while HTTP redirect hops fail", async () => {
  const httpImage = `http://coverartarchive.org/release/${mbid}/123.jpg`;
  assert.equal(selectMusicBrainzCaaImage({ images: [{ id: "123", image: httpImage }] }, "123", mbid), httpImage.replace("http:", "https:"));
  for (const image of [httpImage.replace("coverartarchive.org", "evil.test"), httpImage.replace("//coverartarchive.org", "//user@coverartarchive.org"), httpImage.replace(".org/", ".org:81/"), `http://coverartarchive.org/services/proxy`]) {
    assert.throws(() => selectMusicBrainzCaaImage({ images: [{ id: "123", image }] }, "123", mbid));
  }
  await assert.rejects(fetchMusicBrainzCaaImage(archiveUrl, { releaseMbid: mbid, fetch: fetcher(() => new Response(null, { status: 302, headers: { location: httpImage } })) }), { code: "caa-unsafe-url", retryable: false });
});
test("Archive dn CDN is bounded to requested release and RAW missing exact ID stays complete", async () => {
  const cdn = `https://dn710001.ca.archive.org/0/items/mbid-${mbid}/cover.jpg`;
  assert.equal(isSafeMusicBrainzCaaUrl(cdn, mbid), true);
  assert.equal(isSafeMusicBrainzCaaUrl(cdn, "00000000-0000-0000-0000-000000000000"), false);
  assert.equal(isSafeMusicBrainzCaaUrl(cdn.replace(`mbid-${mbid}`, "other-item"), mbid), false);
  await assert.rejects(fetchMusicBrainzCaaImage(archiveUrl, { releaseMbid: mbid, fetch: fetcher(() => new Response(null, { status: 302, headers: { location: cdn.replace(mbid, "00000000-0000-0000-0000-000000000000") } })) }), { code: "caa-unsafe-url" });
  const raw = await fetchMusicBrainzCaaMetadata(mbid, { fetch: fetcher(() => Response.json({ ...json, release: mbid, untouched: "raw evidence" })) });
  assert.deepEqual(raw, { ...json, release: mbid, untouched: "raw evidence" });
  assert.equal(selectMusicBrainzCaaImage(raw!, "999", mbid), null);
});
test("caller cancellation propagates before further network work", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(fetchMusicBrainzCaaMetadata(mbid, { signal: controller.signal, fetch: fetcher((_url, init) => { init?.signal?.throwIfAborted(); return Response.json(json); }) }), { name: "AbortError" });
});

test("numeric CAA image IDs beyond JS safe integer are preserved and selected exactly", async () => {
  const id = "9007199254740993";
  const result = await fetchMusicBrainzCaaMetadata(mbid, { fetch: fetcher(() => new Response(`{"images":[{"id":${id},"front":true,"image":"${archiveUrl}"}]}`, { headers: { "content-type": "application/json" } })) });
  assert.equal(selectMusicBrainzCaaImage(result!, id, mbid), archiveUrl);
  assert.equal(selectMusicBrainzCaaImage(result!, "9007199254740992", mbid), null);
});
