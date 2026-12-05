import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { createClient } from "redis";
import { fetchProviderRequest } from "../src/lib/covers/provider-request-budget";

const url = "https://api.themoviedb.org/fixture";
const limits = [
  { providerCode: "tmdb", searchesPerDay: 1, backgroundRequestsPerDay: 2, backgroundRequestsPerSecond: 1 },
  { providerCode: "jikan", searchesPerDay: 1, backgroundRequestsPerDay: 0, backgroundRequestsPerSecond: 1 },
] as const;

test("missing Redis defers before either the pre-request hook or fetch", async () => {
  for (const mode of ["interactive", "background"] as const) {
    await assert.rejects(fetchProviderRequest("tmdb", url, {}, {
      mode,
      limits,
      redis: async () => null,
      beforeRequest: async () => assert.fail("pre-request hook reached"),
      fetch: async () => assert.fail("fetch reached"),
    }), { code: "rate-limit-unavailable", retryAfterSeconds: 60 });
  }
});

// Explicit fixture Redis only. Namespace each run so concurrent tests cannot share counters.
const redisUrl = process.env.PROVIDER_REQUEST_BUDGET_TEST_REDIS_URL;
test("Redis coordinates background admission and cooldown across connections", {
  skip: !redisUrl,
  timeout: 10000,
}, async () => {
  const prefix = `test:provider-budget:${randomUUID()}:`;
  const clients = Array.from({ length: 2 }, () => {
    const client = createClient({ url: redisUrl, socket: { reconnectStrategy: false } });
    client.on("error", () => {});
    return client;
  });
  const commands = new Set<string>();
  const redis = clients.map((client) => async () => ({
    eval: (...[script, options]: Parameters<typeof client.eval>) => client.eval(script, {
      ...options,
      keys: options?.keys?.map((key) => {
        const name = prefix + key;
        commands.add(name);
        return name;
      }),
    }),
  }));
  let fetchCount = 0;
  const fetchOk = async () => {
    fetchCount++;
    return new Response(null, { status: 204 });
  };

  try {
    await Promise.all(clients.map((client) => client.connect()));
    const background = (clientIndex: number) => fetchProviderRequest("tmdb", url, {}, {
      mode: "background", limits, redis: redis[clientIndex], fetch: fetchOk,
    });
    const concurrent = await Promise.allSettled([background(0), background(1)]);
    assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
    const rejected = concurrent.find((result) => result.status === "rejected");
    assert.equal(rejected?.reason.code, "provider-rate-limit");
    assert.equal(rejected?.reason.retryAfterSeconds, 1);

    // If the denied call had consumed daily quota, this admission would fail.
    await delay(1050);
    assert.equal((await background(1)).status, 204);
    await assert.rejects(background(0), { code: "provider-daily-limit" });
    assert.equal(fetchCount, 2);

    await assert.rejects(fetchProviderRequest("jikan", "https://api.jikan.moe/fixture", {}, {
      mode: "background", limits, redis: redis[1], fetch: fetchOk,
    }), { code: "provider-background-paused" });
    assert.equal(fetchCount, 2);

    // Background quota does not consume interactive quota, but a real 429 blocks both modes.
    await assert.rejects(fetchProviderRequest("tmdb", url, {}, {
      mode: "interactive",
      limits,
      redis: redis[0],
      fetch: async () => new Response(null, { status: 429, headers: { "Retry-After": "17" } }),
    }), { code: "provider-rate-limit", retryAfterSeconds: 17 });

    for (const mode of ["background", "interactive"] as const) {
      await assert.rejects(fetchProviderRequest("tmdb", url, {}, {
        mode, limits, redis: redis[1], fetch: fetchOk,
      }), { code: "provider-rate-limit", retryAfterSeconds: 17 });
    }
    assert.equal(fetchCount, 2);
    assert.equal((await fetchProviderRequest("jikan", "https://api.jikan.moe/fixture", {}, {
      mode: "interactive", limits, redis: redis[1], fetch: fetchOk,
    })).status, 204);
    assert.equal(fetchCount, 3);

    // An HTTP-date Retry-After also creates the shared cooldown.
    const retryAt = new Date(Date.now() + 30_000);
    await assert.rejects(fetchProviderRequest("jikan", "https://api.jikan.moe/fixture", {}, {
      mode: "interactive",
      chargeInteractive: false,
      redis: redis[0],
      fetch: async () => new Response(null, { status: 429, headers: { "Retry-After": retryAt.toUTCString() } }),
    }), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /provider-rate-limit/);
      return "retryAfterSeconds" in error && Number(error.retryAfterSeconds) >= 29 && Number(error.retryAfterSeconds) <= 30;
    });
  } finally {
    try {
      if (clients[0].isReady && commands.size) await clients[0].del([...commands]);
    } finally {
      await Promise.all(clients.filter((client) => client.isOpen).map((client) => client.close()));
    }
  }
});
