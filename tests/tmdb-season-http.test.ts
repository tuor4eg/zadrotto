import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTmdbSeasonHttp } from "../src/lib/providers/tmdb-season-http";
import { TmdbSeasonEpisodesError } from "../src/lib/providers/tmdb-season-episodes";
import { JobError } from "../src/lib/jobs/types";

type Redis = NonNullable<Awaited<ReturnType<typeof import("../src/lib/services/redis").getRedisClient>>>;
const identity = { seriesId: "1399", seasonId: "3624", seasonNumber: 1 };
const prefix = "test:tmdb-seasons";
const options = () => ({ accessToken: "secret-token", signal: new AbortController().signal, timeoutMs: 2000, maxMib: 1, beforeRequest: async () => {} });
function fixture(config: { fetch?: typeof fetch; unavailable?: boolean; failAcquire?: boolean; failGet?: boolean; reply?: unknown } = {}) {
  let now = 1000, fetched = 0;
  const values = new Map<string, { value: string; expires: number }>();
  const calls: Array<{ script: string; keys: string[]; arguments: string[] }> = [];
  const sets: Array<{ key: string; owner: string; NX: boolean; PX: number }> = [];
  const get = (key: string) => {
    const value = values.get(key);
    if (value && value.expires <= now) { values.delete(key); return undefined; }
    return value;
  };
  const ttl = (key: string) => Math.max(0, (get(key)?.expires ?? now) - now);
  const redis = {
    async set(key: string, owner: string, opts: { NX: boolean; PX: number }) {
      sets.push({ key, owner, ...opts });
      if (opts.NX && get(key)) return null;
      values.set(key, { value: owner, expires: now + opts.PX }); return "OK";
    },
    async get(key: string) { if (config.failGet) throw new Error("redis offline"); return get(key)?.value ?? null; },
    async eval(script: string, input: { keys: string[]; arguments: string[] }) {
      calls.push({ script, ...input });
      const [key, interval, cooldown] = input.keys, [owner, duration] = input.arguments;
      if (script.includes("local c=redis.call")) {
        if (config.failAcquire) throw new Error("redis offline");
        if ("reply" in config) return config.reply;
        if (ttl(cooldown)) return ttl(cooldown);
        if (ttl(key)) return Math.min(ttl(key), 2000);
        if (ttl(interval)) return ttl(interval);
        values.set(key, { value: owner, expires: now + Number(duration) }); return 0;
      }
      if (script.includes("<tonumber(ARGV[1])")) {
        const duration = Number(owner);
        if (ttl(key) < duration) values.set(key, { value: "1", expires: now + duration });
        return 1;
      }
      if (get(key)?.value !== owner) return 0;
      if (script.includes("SET',KEYS[2]")) values.set(interval, { value: "1", expires: now + 2000 });
      values.delete(key); return 1;
    },
  } as unknown as Redis;
  const dependency = { prefix, redis: async () => config.unavailable ? null : redis, fetch: (async (...args: Parameters<typeof fetch>) => { fetched++; return (config.fetch ?? (async () => Response.json({ id: 3624, episodes: [] })))(...args); }) as typeof fetch };
  return { http: createTmdbSeasonHttp(dependency), sibling: () => createTmdbSeasonHttp(dependency), redis, calls, sets, values, ttl, advance(ms: number) { now += ms; }, get fetched() { return fetched; } };
}

test("one fixed season request uses Russian locale, Bearer auth and redirects disabled", async () => {
  let guarded = false;
  const f = fixture({ fetch: async (url, init) => {
    assert.equal(guarded, true);
    assert.equal(String(url), "https://api.themoviedb.org/3/tv/1399/season/1?language=ru-RU");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer secret-token");
    assert.equal(new Headers(init?.headers).get("accept"), "application/json");
    return Response.json({ id: 3624, episodes: [] });
  } });
  assert.deepEqual(await f.http.season(identity, { ...options(), beforeRequest: async () => { guarded = true; } }), { id: 3624, episodes: [] });
  assert.equal(f.fetched, 1);
  assert.equal(f.ttl(`${prefix}:interval`), 2000);
  await assert.rejects(f.sibling().season(identity, options()), { code: "tmdb-season-deferred", deferSeconds: 2 });
  assert.equal(f.fetched, 1);
  f.advance(1999);
  await assert.rejects(f.http.season(identity, options()), { code: "tmdb-season-deferred", deferSeconds: 1 });
  f.advance(1);
  await f.sibling().season(identity, options());
  assert.equal(f.fetched, 2);
});

test("invalid season identity is rejected before Redis acquisition or network", async () => {
  const f = fixture();
  for (const value of [{ ...identity, seriesId: "1399/season/9" }, { ...identity, seasonId: "0" }, { ...identity, seasonNumber: -1 }]) {
    await assert.rejects(f.http.season(value, options()), /INVALID_TMDB_SEASON_IDENTITY/);
    await assert.rejects(f.http.withSeasonLock(value, options().signal, 2000, async () => "unsafe"), /INVALID_TMDB_SEASON_IDENTITY/);
  }
  assert.equal(f.fetched, 0);
  assert.equal(f.calls.length, 0);
  assert.equal(f.sets.length, 0);
});

test("429 and 503 publish Retry-After to shared cooldown; permanent and other transient failures remain distinct", async () => {
  for (const status of [429, 503, 404, 500]) {
    const f = fixture({ fetch: async () => new Response(null, { status, headers: { "retry-after": "17" } }) });
    await assert.rejects(f.http.season(identity, options()), error => error instanceof TmdbSeasonEpisodesError && error.code === `http-${status}` && error.transient === (status === 429 || status >= 500) && error.retryAfterSeconds === ([429, 503].includes(status) ? 17 : 0));
    assert.equal(f.ttl(`${prefix}:cooldown`), [429, 503].includes(status) ? 17000 : 0);
    if ([429, 503].includes(status)) {
      await assert.rejects(f.sibling().season({ ...identity, seasonNumber: 2 }, options()), { code: "tmdb-season-deferred", deferSeconds: 17 });
      assert.equal(f.fetched, 1);
    }
  }
  const until = new Date(Date.now() + 30000).toUTCString();
  const f = fixture({ fetch: async () => new Response(null, { status: 503, headers: { "retry-after": until } }) });
  await assert.rejects(f.http.season(identity, options()), error => error instanceof TmdbSeasonEpisodesError && error.retryAfterSeconds >= 29 && error.retryAfterSeconds <= 30);
  assert.ok(f.ttl(`${prefix}:cooldown`) >= 29000);
});

test("Redis outages and malformed acquisition replies fail closed without a local limiter or network fallback", async () => {
  for (const config of [{ unavailable: true }, { failAcquire: true }, ...[null, undefined, "bad", [], -1].map(reply => ({ reply }))]) {
    const f = fixture(config);
    await assert.rejects(f.http.season(identity, options()), { code: "tmdb-season-deferred" });
    assert.equal(f.fetched, 0);
  }
  const failed = createTmdbSeasonHttp({ redis: async () => { throw new Error("redis unavailable"); }, fetch: async () => { assert.fail("network fallback is forbidden"); } });
  await assert.rejects(failed.season(identity, options()), { code: "tmdb-season-deferred" });
  await assert.rejects(failed.withSeasonLock(identity, options().signal, 2000, async () => "unsafe"), { code: "tmdb-season-deferred" });
});

test("season locks deduplicate workers, have a bounded TTL and release only their own token", async () => {
  const f = fixture();
  let finish!: () => void;
  const waiting = new Promise<void>(resolve => { finish = resolve; });
  const first = f.http.withSeasonLock(identity, options().signal, 2000, async () => { await waiting; return "first"; });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([f.sets[0].key, f.sets[0].NX, f.sets[0].PX], [`${prefix}:season:1399:1`, true, 62000]);
  await assert.rejects(f.sibling().withSeasonLock(identity, options().signal, 2000, async () => "second"), { code: "tmdb-season-deferred", deferSeconds: 2 });
  finish(); assert.equal(await first, "first");
  assert.equal(f.values.has(`${prefix}:season:1399:1`), false);
  await assert.rejects(f.http.withSeasonLock(identity, options().signal, 2000, async () => { throw new Error("work failed"); }), /work failed/);
  assert.equal(f.values.has(`${prefix}:season:1399:1`), false);
  await assert.rejects(f.http.withSeasonLock(identity, options().signal, 2000, async () => {
    f.values.set(`${prefix}:season:1399:1`, { value: "replacement-worker", expires: 999999 });
    return "stale result";
  }), { code: "tmdb-season-deferred" });
  assert.equal(f.values.get(`${prefix}:season:1399:1`)?.value, "replacement-worker");
  const expired = fixture();
  await assert.rejects(expired.http.withSeasonLock(identity, options().signal, 2000, async () => {
    expired.advance(62001); return "expired result";
  }), { code: "tmdb-season-deferred" });
  assert.equal(expired.values.has(`${prefix}:season:1399:1`), false);
  const outage = fixture({ failGet: true });
  await assert.rejects(outage.http.withSeasonLock(identity, options().signal, 2000, async () => "unverified"), { code: "tmdb-season-deferred" });
  assert.equal(outage.values.has(`${prefix}:season:1399:1`), false);
});

test("JSON and response bounds reject invalid bodies and always release the global owner", async () => {
  const responses = [
    () => new Response("broken", { headers: { "content-type": "application/json" } }),
    () => new Response("html", { headers: { "content-type": "text/html" } }),
    () => new Response("{}", { headers: { "content-type": "application/json", "content-length": "2000000" } }),
    () => new Response(Buffer.alloc(1024 * 1024 + 1), { headers: { "content-type": "application/json" } }),
  ];
  for (const response of responses) {
    const f = fixture({ fetch: async () => response() });
    await assert.rejects(f.http.season(identity, options()), error => error instanceof TmdbSeasonEpisodesError && !error.transient && ["invalid-season-response", "http-response-too-large"].includes(error.code));
    assert.equal(f.values.has(`${prefix}:active`), false);
    assert.equal(f.ttl(`${prefix}:interval`), 2000);
  }
});

test("network and timeout errors stay safe; caller abort and pre-request guards stop network work", async () => {
  const offline = fixture({ fetch: async () => { throw new Error("https://secret-token@private.example/unsafe"); } });
  await assert.rejects(offline.http.season(identity, options()), error => error instanceof TmdbSeasonEpisodesError && error.code === "http-network" && error.transient && !error.message.includes("secret-token"));
  const timed = fixture({ fetch: async (_url, init) => new Promise((_resolve, reject) => {
    const keepAlive = setTimeout(() => reject(new Error("test timeout did not abort")), 1000);
    init!.signal!.addEventListener("abort", () => { clearTimeout(keepAlive); reject(init!.signal!.reason); }, { once: true });
  }) });
  await assert.rejects(timed.http.season(identity, { ...options(), timeoutMs: 10 }), { code: "http-timeout", transient: true });
  const aborted = new AbortController(); aborted.abort();
  const f = fixture();
  await assert.rejects(f.http.season(identity, { ...options(), signal: aborted.signal }), { name: "AbortError" });
  const guard = new JobError("lease-lost", "Job guard changed", { retryable: false });
  await assert.rejects(f.http.season(identity, { ...options(), beforeRequest: async () => { throw guard; } }), error => error === guard);
  assert.equal(f.fetched, 0);
  assert.equal(f.values.has(`${prefix}:active`), false);
});
