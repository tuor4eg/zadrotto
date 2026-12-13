import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { version } from "../package.json";
import { createMusicBrainzHttp, musicBrainzRetryAfter } from "@/lib/providers/musicbrainz-http";
import { ProviderRequestDeferredError, type fetchProviderRequest } from "@/lib/covers/provider-request-budget";
import { MusicBrainzTracklistError } from "@/lib/providers/musicbrainz-tracklist";

const id = "83d91898-7763-47d7-b03b-b92132375c47";
process.env.SITE_URL = "https://gikoteka.test";
type Redis = NonNullable<Awaited<ReturnType<typeof import("@/lib/services/redis").getRedisClient>>>;
function fixture(options: { acquire?: number[]; fetch?: typeof fetch; unavailable?: boolean; failGet?: boolean; intervalSeconds?: () => Promise<number>; providerRequest?: typeof fetchProviderRequest } = {}) {
  const calls: Array<{ script: string; keys: string[]; arguments: string[] }> = [];
  let owner: string | null = null;
  const redis = {
    async eval(script: string, input: { keys: string[]; arguments: string[] }) {
      calls.push({ script, ...input });
      if (script.includes("local c=redis.call")) return options.acquire ?? [2,0];
      if (script.includes("return redis.call('DEL'")) { if (owner === input.arguments[0]) owner = null; return 1; }
      return 1;
    },
    async get() { if (options.failGet) throw new Error("offline after work"); return owner; },
    async set(_key: string, token: string) { if (owner) return null; owner = token; return "OK"; },
  } as unknown as Redis;
  const http = createMusicBrainzHttp({ prefix: "test:musicbrainz:unit", providerRequest: options.providerRequest, intervalSeconds: options.intervalSeconds, redis: async () => options.unavailable ? null : redis, fetch: options.fetch ?? (async () => Response.json({ id })) });
  return { http, calls, get owner() { return owner; } };
}
const opts = () => ({ signal: new AbortController().signal, timeoutMs: 2000, maxMib: 1 });
test("release lookup has one request, selected release identity, inc and contact User-Agent", async () => {
  let count = 0;
  const f = fixture({ fetch: async (url, init) => {
    count++;
    const request = new URL(String(url));
    assert.equal(request.pathname, `/ws/2/release/${id}`);
    assert.equal(request.searchParams.get("inc"), "recordings+artist-credits+release-groups+artist-rels+release-group-level-rels+recording-level-rels+work-rels+work-level-rels");
    assert.equal(request.searchParams.get("fmt"), "json");
    assert.equal(new Headers(init?.headers).get("User-Agent"), `Gikoteka/${version} (https://gikoteka.test/)`);
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).has("authorization"), false);
    return Response.json({ id, media: [] });
  } });
  assert.deepEqual(await f.http.release(id, opts()), { id, media: [] });
  assert.equal(count, 1);
  assert.equal(f.calls.filter(c => c.script.includes("SET',KEYS[2]")).length, 1);
  assert.equal(f.calls.find(c => c.script.includes("SET',KEYS[2]"))?.arguments[1], "10000");
});
test("Retry-After accepts seconds and HTTP dates, bounds past dates and malformed values", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  assert.equal(musicBrainzRetryAfter("12", now), 12);
  assert.equal(musicBrainzRetryAfter("Tue, 01 Dec 2026 10:00:23 GMT", now), 23);
  assert.equal(musicBrainzRetryAfter("Tue, 01 Dec 2026 09:00:00 GMT", now), 1);
  assert.equal(musicBrainzRetryAfter("invalid", now), 60);
  assert.equal(musicBrainzRetryAfter(null, now), 60);
});
test("429 and 503 establish shared cooldown; 404 is permanent and 500 transient", async () => {
  for (const status of [429,503,404,500]) {
    const f = fixture({ fetch: async () => new Response(null, { status, headers: { "retry-after": "17" } }) });
    await assert.rejects(f.http.release(id, opts()), error => error instanceof MusicBrainzTracklistError && error.code === `http-${status}` && error.transient === (status !== 404));
    const cooldown = f.calls.find(c => c.script.includes("<tonumber(ARGV[1])"));
    assert.equal(Boolean(cooldown), status === 429 || status === 503);
    if (cooldown) assert.deepEqual(cooldown.arguments, ["17000"]);
  }
});
test("shared cooldown and unavailable Redis fail closed before network", async () => {
  for (const config of [{ unavailable: true }, { acquire: [0,2500] }, { acquire: [1,20000] }, { acquire: [3,1000] }]) {
    let fetched = false;
    const f = fixture({ ...config, fetch: async () => { fetched = true; return Response.json({}); } });
    await assert.rejects(f.http.release(id, opts()), { code: "musicbrainz-http-deferred" });
    assert.equal(fetched, false);
  }
  const f = createMusicBrainzHttp({ redis: async () => { throw new Error("offline"); } });
  await assert.rejects(f.release(id, opts()), { code: "musicbrainz-http-deferred" });
});
test("Redis acquire failure and invalid reply fail closed", async () => {
  for (const reply of [null, "bad", []]) {
    const redis = { eval: async () => reply } as unknown as Redis;
    const http = createMusicBrainzHttp({ redis: async () => redis, fetch: async () => { assert.fail("network must not run"); } });
    await assert.rejects(http.release(id, opts()), { code: "musicbrainz-http-deferred" });
  }
  const offline = createMusicBrainzHttp({ redis: async () => ({ eval: async () => { throw new Error("offline"); } }) as unknown as Redis });
  await assert.rejects(offline.release(id, opts()), { code: "musicbrainz-http-deferred" });
});
test("invalid JSON, wrong content type, declared and streamed oversize all reject", async () => {
  const responses = [() => new Response("broken", { headers: { "content-type": "application/json" } }), () => new Response("html", { headers: { "content-type": "text/html" } }), () => new Response("{}", { headers: { "content-type": "application/json", "content-length": "2000000" } }), () => new Response(Buffer.alloc(1024 * 1024 + 1), { headers: { "content-type": "application/json" } })];
  for (const response of responses) {
    const f = fixture({ fetch: async () => response() });
    await assert.rejects(f.http.release(id, opts()), error => error instanceof MusicBrainzTracklistError && !error.transient && ["invalid-release-response", "http-response-too-large"].includes(error.code));
    assert.ok(f.calls.some(c => c.script.includes("SET',KEYS[2]")), "global owner is released after body errors");
  }
});
test("network errors and timeout use tracklist errors; caller cancellation propagates", async () => {
  const f = fixture({ fetch: async () => { throw new TypeError("network"); } });
  await assert.rejects(f.http.release(id, opts()), { code: "http-network", transient: true });
  const timed = fixture({ fetch: async (_url, init) => new Promise((_resolve,reject) => { const keepAlive = setTimeout(() => reject(new Error("test timeout did not abort")), 1000); init?.signal?.addEventListener("abort", () => { clearTimeout(keepAlive); reject(init.signal!.reason); }, { once: true }); }) });
  await assert.rejects(timed.http.release(id, { ...opts(), timeoutMs: 10 }), { code: "http-timeout", transient: true });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.http.release(id, { ...opts(), signal: controller.signal }), { name: "AbortError" });
});
test("beforeRequest abort or failure never reaches network and releases global owner", async () => {
  let fetched = false;
  const f = fixture({ fetch: async () => { fetched = true; return Response.json({}); } });
  const error = new Error("job guard changed");
  await assert.rejects(f.http.release(id, { ...opts(), beforeRequest: async () => { throw error; } }), { code: "http-network" });
  assert.equal(fetched, false);
  assert.ok(f.calls.some(c => c.script.includes("return redis.call('DEL'")));
  assert.ok(!f.calls.some(c => c.script.includes("SET',KEYS[2]")));
});
test("release lock deduplicates concurrent workers and releases owner on failure", async () => {
  const f = fixture();
  let unlock!: () => void;
  const waiting = new Promise<void>(resolve => { unlock = resolve; });
  const first = f.http.withReleaseLock(id, opts().signal, 2000, async () => { await waiting; return "first"; });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(f.owner);
  await assert.rejects(f.http.withReleaseLock(id, opts().signal, 2000, async () => "second"), { code: "musicbrainz-http-deferred" });
  unlock(); assert.equal(await first, "first"); assert.equal(f.owner, null);
  await assert.rejects(f.http.withReleaseLock(id, opts().signal, 2000, async () => { throw new Error("work failed"); }), /work failed/);
  assert.equal(f.owner, null);
  const outage = fixture({ failGet: true });
  await assert.rejects(outage.http.withReleaseLock(id, opts().signal, 2000, async () => "must not return"), { code: "musicbrainz-http-deferred" });
  assert.equal(outage.owner, null);
});


test("configured interval is read per HTTP request and passed to the shared Redis quiet interval", async () => {
  let seconds = 17;
  const f = fixture({ intervalSeconds: async () => seconds });
  await f.http.release(id, opts());
  seconds = 30;
  await f.http.release(id, opts());
  assert.deepEqual(f.calls.filter(call => call.script.includes("SET',KEYS[2]")).map(call => call.arguments[1]), ["17000", "30000"]);
});

test("background admission defers MusicBrainz without recording an HTTP attempt", async () => {
  let attempts = 0;
  const f = fixture({ providerRequest: async (provider, _url, _init, options) => {
    assert.equal(provider, "musicbrainz");
    assert.equal(options.mode, "background");
    assert.equal(options.requestTimeoutMs, 60000);
    assert.equal(options.returnRateLimitedResponse, true);
    throw new ProviderRequestDeferredError("provider-background-paused", 300);
  } });
  await assert.rejects(f.http.release(id, { ...opts(), timeoutMs: 60000, beforeRequest: async () => { attempts++; } }), {
    code: "provider-background-paused", deferSeconds: 300,
  });
  assert.equal(attempts, 0);
  assert.ok(f.calls.some(c => c.script.includes("return redis.call('DEL'")));
  assert.ok(!f.calls.some(c => c.script.includes("SET',KEYS[2]")));
});
