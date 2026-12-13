import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { createClient } from "redis";
import { fetchProviderRequest, providerPriorityKey, withProviderRequestPriority } from "../src/lib/covers/provider-request-budget";
import { fetchAniList } from "../src/lib/covers/anilist-request";
import { createBggRuntime } from "../src/lib/covers/providers/bgg-runtime";
import { fetchBggXml } from "../src/lib/providers/bgg-fetch";
import { createMusicBrainzHttp } from "../src/lib/providers/musicbrainz-http";
import { createTmdbSeasonHttp } from "../src/lib/providers/tmdb-season-http";
import { createGameProviderFetch } from "../src/lib/covers/game-provider-budget";
import { withJobExecutionContext } from "../src/lib/jobs/execution-context";
import { runWithProviderRequestTimeout } from "../src/lib/covers/provider-request-timeout";

const redisUrl = process.env.PROVIDER_REQUEST_BUDGET_TEST_REDIS_URL;
const limits = ["tmdb", "jikan", "igdb", "rawg"].map(providerCode => ({
  providerCode, searchesPerDay: 100, backgroundRequestsPerDay: 100, backgroundRequestsPerSecond: 100,
}));
const background = { type: "media.metadata-backfill", queue: "background", priority: "background" } as const;
function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

test("provider priority fails closed on malformed Redis replies", async () => {
  for (const mode of ["interactive", "background"] as const) {
    await assert.rejects(withProviderRequestPriority("tmdb", mode, undefined,
      async () => assert.fail("request admitted"), async () => ({ eval: async () => ["invalid"] })),
    { code: "rate-limit-unavailable" });
  }
});

test("an explicit transport timeout is preserved instead of the default context timeout", async t => {
  const durations: number[] = [];
  const original = AbortSignal.timeout;
  t.mock.method(AbortSignal, "timeout", (duration: number) => { durations.push(duration); return original(duration); });
  const registrationTtls: string[] = [];
  await fetchProviderRequest("tmdb", "https://fixture.invalid", {}, {
    mode: "interactive", chargeInteractive: false, requestTimeoutMs: 60000,
    redis: async () => ({ eval: async (script, options) => {
      if (script.includes("now + tonumber(ARGV[2])")) { registrationTtls.push(options!.arguments![1]); return 1; }
      if (script.includes("ZREM',")) return 1;
      return [0, 0];
    } }),
    fetch: async () => new Response(null, { status: 204 }),
  });
  assert.deepEqual(durations, [60000]);
  assert.deepEqual(registrationTtls, ["61000"]);
});

test("distributed provider priority, cancellation and specialized gates", { skip: !redisUrl, timeout: 15000 }, async t => {
  const originalSiteUrl = process.env.SITE_URL;
  process.env.SITE_URL = "http://localhost:3000";
  const clients = [createClient({ url: redisUrl }), createClient({ url: redisUrl })];
  clients.forEach(client => client.on("error", () => {}));
  const prefix = `test:priority:${randomUUID()}:`;
  const keys = new Set<string>();
  const mappedKey = (key: string) => { keys.add(prefix + key); return prefix + key; };
  let onEval: ((script: string) => void) | undefined;
  const connections = clients.map(client => ({
    eval: async (...[script, options]: Parameters<typeof client.eval>) => {
      const result = await client.eval(script, { ...options, keys: options?.keys?.map(mappedKey) });
      onEval?.(script);
      return result;
    },
    zRem: (key: string, value: string) => client.zRem(mappedKey(key), value),
    get: (key: string) => client.get(mappedKey(key)),
    set: (key: string, value: string, options: { NX?: boolean; PX?: number; EX?: number }) => client.set(mappedKey(key), value, options),
  }));
  const factory = (index = 0) => async () => connections[index];
  const request = (provider: "tmdb" | "jikan", mode: "interactive" | "background", fetch: typeof globalThis.fetch, signal?: AbortSignal, index = 0) =>
    fetchProviderRequest(provider, `https://${provider}.invalid/fixture`, { signal }, { mode, limits: limits as never, redis: factory(index), fetch });
  const ok: typeof fetch = async () => new Response(null, { status: 204 });
  try {
    await Promise.all(clients.map(client => client.connect()));
    await t.test("interactive demand blocks only its provider without spending background quota", async () => {
      const entered = latch(), finish = latch();
      const interactive = request("tmdb", "interactive", async () => { entered.resolve(); await finish.promise; return ok("https://fixture"); });
      await entered.promise;
      try {
        await assert.rejects(request("tmdb", "background", async () => assert.fail("background reached HTTP"), undefined, 1), { code: "provider-interactive-priority" });
        assert.equal((await request("jikan", "background", ok, undefined, 1)).status, 204);
        assert.equal([...keys].some(key => /provider-background:tmdb:day/.test(key)), false);
      } finally { finish.resolve(); await interactive; }
      assert.equal((await request("tmdb", "background", ok, undefined, 1)).status, 204);
      assert.equal(await clients[0].zCard(mappedKey(providerPriorityKey("tmdb"))), 0);
    });
    await t.test("cancelling one user preserves another user's lease and releases cancelled work", async () => {
      const entered = [latch(), latch()], abort = [new AbortController(), new AbortController()];
      const pending = abort.map((controller, index) => request("tmdb", "interactive", async (_url, init) => {
        entered[index].resolve(); await delay(10000, undefined, { signal: init?.signal ?? undefined }); return ok("https://fixture");
      }, controller.signal, index).then(() => null, error => error));
      await Promise.all(entered.map(item => item.promise));
      abort[0].abort();
      assert.ok(await pending[0]);
      assert.equal(await clients[0].zCard(mappedKey(providerPriorityKey("tmdb"))), 1);
      await assert.rejects(request("tmdb", "background", ok), { code: "provider-interactive-priority" });
      abort[1].abort();
      assert.ok(await pending[1]);
      assert.equal(await clients[0].zCard(mappedKey(providerPriorityKey("tmdb"))), 0);
    });
    await t.test("timeout includes gate waiting; expired crash leases do not block background", async () => {
      const started = Date.now();
      await assert.rejects(runWithProviderRequestTimeout(1000, () => withProviderRequestPriority("jikan", "interactive", undefined,
        signal => delay(10000, undefined, { signal }), factory())), { name: "AbortError" });
      assert.ok(Date.now() - started < 3000);
      const key = mappedKey(providerPriorityKey("jikan"));
      assert.equal(await clients[0].zCard(key), 0);
      await clients[0].zAdd(key, { score: Date.now() - 1000, value: "crashed-user" });
      await request("jikan", "background", ok);
      assert.equal(await clients[0].zCard(key), 0);
    });
    await t.test("an already waiting AniList worker yields the next upstream slot to the user", async () => {
      const waiting = latch();
      onEval = script => { if (script.includes("local cooldown =")) waiting.resolve(); };
      await clients[0].set(mappedKey("anilist:api:request-slot:v1"), "1", { PX: 500 });
      const worker = withJobExecutionContext(background, () => fetchAniList("https://graphql.anilist.co", {}, {
        redis: connections[0] as never, fetchImpl: async () => assert.fail("background stole the slot"),
      })).then(() => null, error => error);
      await waiting.promise;
      const entered = latch(), finish = latch();
      const user = fetchAniList("https://graphql.anilist.co", {}, { redis: connections[1] as never, fetchImpl: async () => { entered.resolve(); await finish.promise; return ok("https://fixture"); } });
      await entered.promise;
      try { assert.equal((await worker)?.code, "provider-interactive-priority"); }
      finally { finish.resolve(); assert.equal((await user).status, 204); }
      onEval = undefined;
    });
    await t.test("BGG announces user demand before its five-second gate", async () => {
      const runtime = createBggRuntime({ redis: factory() });
      const waiting = latch();
      onEval = script => { if (script.includes("local ttl = redis.call('PTTL', KEYS[1])")) waiting.resolve(); };
      await clients[0].set(mappedKey("bgg:xml:request-slot"), "1", { PX: 500 });
      const worker = withJobExecutionContext(background, () => fetchBggXml("thing", { id: "1" }, { token: "fixture", signal: AbortSignal.timeout(3000) }, {
        runtime, fetch: async () => assert.fail("BGG background stole the slot"),
      })).then(() => null, error => error);
      await waiting.promise;
      const entered = latch(), finish = latch();
      const user = fetchBggXml("thing", { id: "2" }, { token: "fixture", signal: AbortSignal.timeout(3000) }, {
        runtime, fetch: async () => { entered.resolve(); await finish.promise; return new Response("<items/>", { headers: { "content-type": "application/xml" } }); },
      });
      await entered.promise;
      try { assert.equal((await worker)?.code, "provider-interactive-priority"); }
      finally { finish.resolve(); assert.equal(await user, "<items/>"); }
      onEval = undefined;
    });
    await t.test("MusicBrainz and TMDB seasons do not reserve gates or quiet intervals for a yielding background call", async () => {
      for (const provider of ["musicbrainz", "tmdb"] as const) {
        const entered = latch(), finish = latch();
        const user = withProviderRequestPriority(provider, "interactive", undefined, async () => { entered.resolve(); await finish.promise; }, factory());
        await entered.promise;
        const prefix = `native-${provider}`;
        const deps = { prefix, redis: factory(1) as never, fetch: async () => assert.fail("native gate reached HTTP") };
        try {
          if (provider === "musicbrainz") {
            await assert.rejects(createMusicBrainzHttp(deps).release("00000000-0000-4000-8000-000000000001", { signal: AbortSignal.timeout(3000), timeoutMs: 2000, maxMib: 1 }), { code: "provider-interactive-priority" });
          } else {
            await assert.rejects(createTmdbSeasonHttp(deps).season({ seriesId: "123", seasonId: "456", seasonNumber: 1 }, { accessToken: "fixture", signal: AbortSignal.timeout(3000), timeoutMs: 2000, maxMib: 1, beforeRequest: async () => {} }), { code: "provider-interactive-priority" });
          }
          assert.equal(await clients[0].get(mappedKey(`${prefix}:active`)), null);
          assert.equal(await clients[0].get(mappedKey(`${prefix}:interval`)), null);
        } finally { finish.resolve(); await user; }
      }
    });
    await t.test("both game-provider gates yield before consuming a shared slot or quota", async () => {
      const game = createGameProviderFetch({ redis: factory(1), limits: limits as never, fetch: ok });
      for (const provider of ["igdb", "rawg"] as const) {
        const entered = latch(), finish = latch();
        const interactive = withProviderRequestPriority(provider, "interactive", undefined, async () => { entered.resolve(); await finish.promise; }, factory());
        await entered.promise;
        try {
          await assert.rejects(game(provider, "https://fixture.invalid", {}, true), { code: "provider-interactive-priority" });
          assert.equal(await clients[0].get(mappedKey(`game-provider:${provider}:second`)), null);
        } finally { finish.resolve(); await interactive; }
        assert.equal((await game(provider, "https://fixture.invalid", {}, true)).status, 204);
      }
    });
  } finally {
    if (originalSiteUrl === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = originalSiteUrl;
    if (clients[0].isReady && keys.size) await clients[0].del([...keys]);
    await Promise.all(clients.filter(client => client.isOpen).map(client => client.close()));
  }
});
