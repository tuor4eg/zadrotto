import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTmdbSeasonEpisodesHandler } from "../src/lib/providers/tmdb-season-episodes-job";
import { parseSeasonEpisodesPayload, TMDB_SEASON_REFRESH_MS, TmdbSeasonEpisodesError, type SeasonIdentity, type SeasonEpisodesCheckpoint } from "../src/lib/providers/tmdb-season-episodes";
import { snapshotHash } from "../src/lib/providers/snapshot-values";
import { getProviderUsageField } from "../src/lib/covers/provider-request-usage";
import { JobError } from "../src/lib/jobs/types";
import type { SeasonEpisodesTarget } from "../src/db/queries/tmdb-season-episodes";
import type { JSONValue } from "../src/lib/providers/types";

type Dependencies = NonNullable<Parameters<typeof createTmdbSeasonEpisodesHandler>[0]>;
type Snapshot = Awaited<ReturnType<NonNullable<Dependencies["getSnapshot"]>>>;
type Applied = Parameters<NonNullable<Dependencies["apply"]>>[0];
const target: SeasonEpisodesTarget = { mediaItemId: 7, mediaTitle: "Fixture series", partId: 11, seriesId: "1399", seasonId: "3624", seasonNumber: 1, completed: false, attempts: 2, loadedAt: null };
const raw: JSONValue = { id: 3624, season_number: 1, episodes: [{ id: 99, episode_number: 1, name: "Pilot", runtime: 45, show_id: 1399, season_number: 1 }] };
const cached = (payload: JSONValue = raw, time = Date.now(), hash = snapshotHash(payload)): Snapshot => ({ id: 8, payload, payloadHash: hash, fetchedAt: new Date(time) }) as Snapshot;
function fixture(options: { snapshots?: Snapshot[]; response?: JSONValue; target?: Partial<SeasonEpisodesTarget> | null; enabled?: boolean; token?: string; acquireError?: Error; httpError?: Error; beforeError?: Error } = {}) {
  const progress: Array<{ checkpoint: SeasonEpisodesCheckpoint; guard: unknown }> = [], applied: Applied[] = [];
  const saved: Array<Parameters<NonNullable<Dependencies["saveSnapshot"]>>> = [];
  const usageFields: string[] = [];
  const requests: Array<{ identity: SeasonIdentity; options: Parameters<NonNullable<Dependencies["http"]>["season"]>[1] }> = [];
  let snapshotReads = 0, claims = 0, configurations = 0, reservations = 0, locks = 0;
  const deps: Dependencies = {
    configuration: async () => {
      configurations++;
      return { enabled: options.enabled ?? true, accessToken: options.token ?? "token", timeoutMs: 2000, maxMib: 1, beforeRequest: async () => { if (options.beforeError) throw options.beforeError; reservations++; } };
    },
    claim: async (_guard, signal) => { signal.throwIfAborted(); claims++; return options.target === null ? null : { ...target, ...options.target }; },
    progress: async (guard, _payload, checkpoint) => { progress.push({ guard, checkpoint: structuredClone(checkpoint) }); },
    apply: async input => { applied.push({ ...input, checkpoint: structuredClone(input.checkpoint) }); return 1; },
    getSnapshot: async () => options.snapshots?.[snapshotReads++] ?? null,
    saveSnapshot: async (...args) => { saved.push(args); return { id: 22, payloadHash: args[0].payloadHash } as NonNullable<Snapshot>; },
    requestStartedAt: async () => new Date("2026-12-01T10:00:00.000Z"),
    http: {
      async withSeasonLock<T>(_identity: SeasonIdentity, signal: AbortSignal, _timeoutMs: number, work: (signal: AbortSignal) => Promise<T>) {
        locks++; if (options.acquireError) throw options.acquireError; return work(signal);
      },
      async season(identity, requestOptions) {
        requests.push({ identity, options: requestOptions });
        usageFields.push(getProviderUsageField("tmdb", "https://api.themoviedb.org/3/tv/1399/season/1"));
        if (options.acquireError) throw options.acquireError;
        await requestOptions.beforeRequest();
        if (options.httpError) throw options.httpError;
        return options.response ?? raw;
      },
    },
  };
  const handler = createTmdbSeasonEpisodesHandler(deps);
  return { progress, applied, saved, requests, usageFields, handler,
    get claims() { return claims; }, get configurations() { return configurations; }, get reservations() { return reservations; }, get locks() { return locks; },
    execute(payload: Record<string, unknown> = {}) {
      return handler.execute({ payload: parseSeasonEpisodesPayload(payload), runId: 40, lockToken: "lease", source: "schedule", attempt: 1, jobId: 9, signal: new AbortController().signal });
    },
  };
}

test("a validated fresh RAW snapshot fills a season without Redis, credentials reservation or HTTP", async () => {
  const f = fixture({ snapshots: [cached()] });
  await f.execute({ maxSeasons: 1 });
  assert.deepEqual(f.applied[0].ref, { id: 8, payloadHash: snapshotHash(raw) });
  assert.deepEqual(f.applied[0].guard, { runId: 40, lockToken: "lease" });
  assert.deepEqual([f.applied[0].checkpoint.attempts, f.applied[0].checkpoint.processed, f.applied[0].checkpoint.cached, f.applied[0].checkpoint.seasonsProcessed], [0, 1, 1, 1]);
  assert.deepEqual([f.requests.length, f.reservations, f.saved.length, f.locks], [0, 0, 0, 0]);
  assert.equal(f.progress.at(-1)?.checkpoint.stage, "season-budget-exhausted");
});

test("HTTP-only collection validates and saves RAW before an atomic apply with a durable request checkpoint", async () => {
  const f = fixture();
  await f.execute({ limit: 1 });
  assert.equal(f.requests.length, 1); assert.equal(f.reservations, 1);
  assert.deepEqual(JSON.parse(f.usageFields[0])[3], { mediaItemId: 7, title: "Fixture series", seasonNumber: 1 });
  assert.equal(JSON.parse(getProviderUsageField("tmdb")).length, 3);
  assert.deepEqual([f.requests[0].options.accessToken, f.requests[0].options.maxMib], ["token", 1]);
  assert.ok(f.requests[0].options.timeoutMs > 0 && f.requests[0].options.timeoutMs <= 2000);
  assert.deepEqual(f.saved[0][1], { runId: 40, lockToken: "lease" });
  assert.deepEqual(f.saved[0][0].payload, raw);
  assert.equal(f.saved[0][0].payloadHash, snapshotHash(raw));
  assert.deepEqual(f.applied[0].ref, { id: 22, payloadHash: snapshotHash(raw) });
  assert.equal(f.applied[0].error, undefined);
  assert.equal(f.applied[0].checkpoint.attempts, 1);
  assert.equal(f.applied[0].checkpoint.cached, 0);
  assert.equal(f.progress.some(row => row.checkpoint.attempts === 1 && row.checkpoint.seasonsProcessed === 0), true);
  assert.equal(f.progress.at(-1)?.checkpoint.stage, "budget-exhausted");
});

test("invalid, stale or already-applied cache is fetched again, while ended series and cache produced during lock wait reuse RAW", async () => {
  for (const snapshot of [cached({ id: 1 }), cached(raw, Date.now() - TMDB_SEASON_REFRESH_MS - 1000), cached(raw, Date.now(), "bad-hash")]) {
    const f = fixture({ snapshots: [snapshot, snapshot] });
    await f.execute({ limit: 1 });
    assert.equal(f.requests.length, 1); assert.equal(f.applied[0].ref?.id, 22);
  }
  const applied = fixture({ snapshots: [cached(raw, Date.now() - 1000)], target: { loadedAt: new Date().toISOString() } });
  await applied.execute({ limit: 1 }); assert.equal(applied.requests.length, 1);
  const ended = fixture({ snapshots: [cached(raw, Date.now() - 2 * TMDB_SEASON_REFRESH_MS)], target: { completed: true } });
  await ended.execute({ maxSeasons: 1 }); assert.equal(ended.requests.length, 0);
  const shared = fixture({ snapshots: [null, cached()] });
  await shared.execute({ maxSeasons: 1 });
  assert.equal(shared.locks, 1); assert.equal(shared.requests.length, 0); assert.equal(shared.applied[0].checkpoint.cached, 1);
});

test("provider errors update only retry metadata through apply and invalid RAW never replaces a usable snapshot", async () => {
  for (const config of [{ httpError: new TmdbSeasonEpisodesError("http-503", true, 600) }, { response: { id: 999, season_number: 1, episodes: [] } }]) {
    const f = fixture(config);
    await f.execute({ limit: 1 });
    const applied = f.applied[0];
    assert.equal(f.saved.length, 0);
    assert.equal(applied.ref, undefined);
    assert.equal(applied.error?.attempts, 3);
    assert.deepEqual(applied.error?.source, { seriesId: "1399", seasonId: "3624", seasonNumber: 1 });
    assert.equal(applied.checkpoint.failed, 1);
    assert.equal(applied.checkpoint.processed, 0);
    assert.ok(Date.parse(applied.error!.nextRetryAt) > Date.parse(applied.error!.at));
    assert.equal("episodes" in applied, false);
  }
});

test("all three durable budgets stop before configuration or claim and preserve the original deadline", async () => {
  const checkpoint = { attempts: 0, processed: 4, cached: 3, failed: 1, seasonsProcessed: 0, startedAt: new Date().toISOString() };
  for (const [payload, stage] of [
    [{ limit: 1, checkpoint: { ...checkpoint, attempts: 1 } }, "budget-exhausted"],
    [{ maxSeasons: 1, checkpoint: { ...checkpoint, seasonsProcessed: 1 } }, "season-budget-exhausted"],
    [{ maxRuntimeSeconds: 10, checkpoint: { ...checkpoint, startedAt: new Date(Date.now() - 11000).toISOString() } }, "time-budget-exhausted"],
  ] as const) {
    const f = fixture(); await f.execute(payload);
    assert.equal(f.configurations, 0); assert.equal(f.claims, 0); assert.equal(f.requests.length, 0);
    assert.equal(f.progress.at(-1)?.checkpoint.stage, stage);
    assert.equal(f.progress.at(-1)?.checkpoint.startedAt, payload.checkpoint.startedAt);
    assert.equal(f.progress.at(-1)?.checkpoint.processed, 4);
  }
  const f = fixture();
  await assert.rejects(f.execute({ checkpoint }), { code: "season-episodes-continue", deferSeconds: 2 });
  assert.equal(f.applied[0].checkpoint.startedAt, checkpoint.startedAt);
  assert.equal(f.applied[0].checkpoint.seasonsProcessed, 1);
});

test("Redis and quota deferrals do not consume HTTP attempts or produce error facts", async () => {
  for (const config of [{ acquireError: new JobError("tmdb-season-deferred", "Redis offline", { deferSeconds: 600 }) }, { beforeError: new JobError("provider-daily-limit", "Quota", { deferSeconds: 3600 }) }]) {
    const f = fixture(config);
    await assert.rejects(f.execute(), error => error instanceof JobError && error.deferSeconds !== null && error.deferSeconds > 0 && error.deferSeconds <= 120);
    assert.equal(f.applied.length, 0); assert.equal(f.saved.length, 0);
    assert.ok(f.progress.every(row => row.checkpoint.attempts === 0));
    assert.equal(f.reservations, 0);
  }
});

test("disabled providers, missing credentials and an empty queue stop without HTTP or an attempt", async () => {
  for (const [config, stage] of [[{ enabled: false }, "provider-disabled"], [{ token: "" }, "credentials-missing"], [{ target: null }, "complete"]] as const) {
    const f = fixture(config); await f.execute();
    assert.equal(f.requests.length, 0); assert.equal(f.applied.length, 0);
    assert.equal(f.progress.at(-1)?.checkpoint.stage, stage);
    assert.equal(f.progress.at(-1)?.checkpoint.attempts, 0);
    if (stage !== "complete") assert.equal(f.claims, 0);
  }
});
