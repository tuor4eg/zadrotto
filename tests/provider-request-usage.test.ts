import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createClient } from "redis";
import { withJobExecutionContext } from "../src/lib/jobs/execution-context";
import { fetchProviderRequest } from "../src/lib/covers/provider-request-budget";
import { getProviderBackgroundUsage, getProviderBackgroundUsageKey, getProviderRequestOperation, getProviderUsageField, MAX_PROVIDER_USAGE_GROUPS, PROVIDER_USAGE_OVERFLOW, withProviderRequestUsageTarget } from "../src/lib/covers/provider-request-usage";

const context = { type: "media.tmdb-season-episodes", runId: 42, queue: "background", priority: 0 } as const;
const url = "https://api.themoviedb.org/3/tv/123/season/2?api_key=SECRET&query=PRIVATE";

test("TMDB operations omit external IDs, query strings and credentials", () => {
  const cases = [
    [url, "Сезоны TMDB"],
    ["https://api.themoviedb.org/3/search/movie?query=PRIVATE", "Поиск TMDB"],
    ["https://api.themoviedb.org/3/movie/123/images", "Изображения TMDB"],
    ["https://api.themoviedb.org/3/tv/123/season/2/episode/3", "Эпизоды TMDB"],
    ["https://api.themoviedb.org/3/tv/123", "Сериалы TMDB"],
    ["https://api.themoviedb.org/3/movie/123", "Фильмы TMDB"],
    ["https://api.themoviedb.org/3/person/123", "Персоны TMDB"],
    ["invalid", "Другие операции TMDB"],
  ];
  for (const [url, expected] of cases) assert.equal(getProviderRequestOperation("tmdb", url), expected);
  const field = withJobExecutionContext(context, () => getProviderUsageField("tmdb", url));
  assert.deepEqual(JSON.parse(field), [context.type, 42, "Сезоны TMDB"]);
  assert.doesNotMatch(field, /SECRET|PRIVATE|123/);
  assert.equal(getProviderRequestOperation("jikan", url), "HTTP API");
});

test("daily detail keys follow the existing UTC window", () => {
  const before = getProviderBackgroundUsageKey("tmdb", new Date("2026-12-05T23:59:59Z"));
  const after = getProviderBackgroundUsageKey("tmdb", new Date("2026-12-06T00:00:00Z"));
  assert.notEqual(before, after);
  assert.match(before, /^provider-background:tmdb:day:/);
});

test("missing Redis and malformed counters are explicitly unavailable", async () => {
  assert.deepEqual(await getProviderBackgroundUsage("tmdb", { redis: async () => null }), { providerCode: "tmdb", used: null, details: null });
  const redis = async () => ({ eval: async () => ["broken", []] });
  assert.equal((await getProviderBackgroundUsage("tmdb", { redis })).used, null);
});

const redisUrl = process.env.PROVIDER_REQUEST_BUDGET_TEST_REDIS_URL;
test("atomic usage records admitted attempts, bounds cardinality and preserves old totals", { skip: !redisUrl, timeout: 10000 }, async () => {
  const client = createClient({ url: redisUrl, socket: { reconnectStrategy: false } });
  client.on("error", () => {});
  const prefix = `test:usage:${randomUUID()}:`;
  const keys = new Set<string>();
  const redis = async () => ({
    eval: (...[script, options]: Parameters<typeof client.eval>) => client.eval(script, {
      ...options, keys: options?.keys?.map(key => { keys.add(prefix + key); return prefix + key; }),
    }),
  });
  const limits = [{ providerCode: "tmdb", searchesPerDay: 10, backgroundRequestsPerDay: 3, backgroundRequestsPerSecond: 1000 }] as const;
  const request = (fetch: typeof globalThis.fetch = async () => new Response(null, { status: 204 })) => withJobExecutionContext(context,
    () => fetchProviderRequest("tmdb", url, {}, { mode: "background", limits, redis, fetch }));
  try {
    await client.connect();
    const empty = await getProviderBackgroundUsage("tmdb", { redis });
    assert.deepEqual(empty, { providerCode: "tmdb", used: 0, details: [] });
    await Promise.all([request(), request()]);
    await assert.rejects(request(async () => { throw new Error("network failure"); }), /network failure/);
    await assert.rejects(request(), { code: "provider-daily-limit" });
    let usage = await getProviderBackgroundUsage("tmdb", { redis });
    assert.equal(usage.used, 3);
    assert.deepEqual(usage.details, [{ jobType: context.type, runId: 42, operation: "Сезоны TMDB", count: 3 }]);
    const day = [...keys].find(key => /:day:\d+$/.test(key))!;
    assert.ok(await client.ttl(`${day}:details`) > 0);
    assert.ok(Math.abs(await client.ttl(day) - await client.ttl(`${day}:details`)) <= 1);

    // Simulate requests made before rollout: the total must not be reset or invented.
    await client.del(`${day}:details`);
    usage = await getProviderBackgroundUsage("tmdb", { redis });
    assert.equal(usage.used, 3);
    assert.deepEqual(usage.details, []);

    // A full detail hash admits new groups into one bounded overflow bucket.
    await client.set(day, 0);
    const seed = Object.fromEntries(Array.from({ length: MAX_PROVIDER_USAGE_GROUPS }, (_, i) => [JSON.stringify(["seed", i + 1, i === 0 ? "Сезоны TMDB" : "HTTP API"]), "1"]));
    await client.hSet(`${day}:details`, seed);
    await withProviderRequestUsageTarget({ mediaItemId: 12, title: "Сериал", seasonNumber: 2 }, () => request());
    assert.equal(await client.hLen(`${day}:details`), MAX_PROVIDER_USAGE_GROUPS + 1);
    assert.equal(await client.hGet(`${day}:details`, PROVIDER_USAGE_OVERFLOW), "1");
    await withJobExecutionContext({ ...context, type: "seed", runId: 1 }, () => fetchProviderRequest("tmdb", url, {}, {
      mode: "background", limits, redis, fetch: async () => new Response(null, { status: 204 }),
    }));
    assert.equal(await client.hLen(`${day}:details`), MAX_PROVIDER_USAGE_GROUPS + 1);

    assert.equal(await client.hGet(`${day}:details`, JSON.stringify(["seed", 1, "Сезоны TMDB"])), "2");

    // Interactive quota must not write background details.
    const before = await client.hGet(`${day}:details`, PROVIDER_USAGE_OVERFLOW);
    await fetchProviderRequest("tmdb", url, {}, { mode: "interactive", limits, redis, fetch: async () => new Response(null, { status: 204 }) });
    assert.equal(await client.hGet(`${day}:details`, PROVIDER_USAGE_OVERFLOW), before);
  } finally {
    if (client.isReady && keys.size) await client.del([...keys]);
    if (client.isOpen) await client.close();
  }
});

test("usage groups combine runs of the same job and operation without losing counts", async () => {
  const { groupProviderRequestUsage } = await import("../src/lib/covers/provider-request-usage");
  const groups = groupProviderRequestUsage([
    { jobType: "tracklists", operation: "HTTP API", runId: 1, count: 7 },
    { jobType: "tracklists", operation: "HTTP API", runId: 2, count: 6 },
    { jobType: "snapshots", operation: "HTTP API", runId: 3, count: 4 },
    { jobType: "tracklists", operation: "other", runId: 4, count: 1 },
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].count, 13);
  assert.equal(groups[0].runs.length, 2);
  assert.equal(groups.reduce((sum, group) => sum + group.count, 0), 18);
  assert.deepEqual(groupProviderRequestUsage([]), []);
});

test("season usage context survives async work and restores the enclosing target", async () => {
  const { withProviderRequestUsageTarget } = await import("../src/lib/covers/provider-request-usage");
  const target = { mediaItemId: 12, title: "Сериал", seasonNumber: 0 };
  await withJobExecutionContext(context, () => withProviderRequestUsageTarget(target, async () => {
    await Promise.resolve();
    assert.deepEqual(JSON.parse(getProviderUsageField("tmdb", url)), [context.type, 42, "Сезоны TMDB", target]);
    withProviderRequestUsageTarget({ ...target, seasonNumber: 2 }, () => {
      assert.equal(JSON.parse(getProviderUsageField("tmdb", url))[3].seasonNumber, 2);
    });
    assert.deepEqual(JSON.parse(getProviderUsageField("tmdb", url))[3], target);
  }));
  assert.equal(JSON.parse(getProviderUsageField("tmdb", url)).length, 3);
});

test("usage reads legacy and season fields and combines repeated run and season counts", async () => {
  const { groupProviderRequestUsage } = await import("../src/lib/covers/provider-request-usage");
  const target = { mediaItemId: 12, title: "Сериал", seasonNumber: 2 };
  const field = [context.type, 42, "Сезоны TMDB"];
  const redis = async () => ({ eval: async () => ["10", [
    JSON.stringify(field), "2", JSON.stringify([...field, target]), "3",
    JSON.stringify([...field, { ...target, title: "Новое имя" }]), "4",
    JSON.stringify([...field, { ...target, seasonNumber: 3 }]), "1",
  ]] });
  const usage = await getProviderBackgroundUsage("tmdb", { redis });
  assert.equal(usage.used, 10);
  assert.equal(usage.details?.length, 4);
  const groups = groupProviderRequestUsage(usage.details!);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 10);
  assert.equal(groups[0].runs.length, 1);
  assert.equal(groups[0].runs[0].count, 10);
  assert.equal(groups[0].runs[0].targets.length, 2);
  assert.equal(groups[0].runs[0].targets.find(row => row.seasonNumber === 2)?.count, 7);
});

test("invalid season attribution makes usage explicitly unavailable", async () => {
  for (const target of [null, {}, { mediaItemId: 1, title: "Сериал", seasonNumber: -1 }, { mediaItemId: 0, title: "Сериал", seasonNumber: 1 }]) {
    const redis = async () => ({ eval: async () => ["1", [JSON.stringify([context.type, 42, "Сезоны TMDB", target]), "1"]] });
    assert.equal((await getProviderBackgroundUsage("tmdb", { redis })).details, null);
  }
});
