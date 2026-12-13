import assert from "node:assert/strict";
import { test } from "node:test";
import { createMetadataBackfillCheckpoint, parseMetadataBackfillCheckpoint, runResumableMetadataBackfill } from "../src/lib/media/metadata-backfill-progress";
import type { MetadataJobContext, MetadataJobItem, MetadataJobStore } from "../src/lib/media/metadata-jobs";
import type { MediaTitleCandidate } from "../src/lib/covers/types";

const item = (id: number): MetadataJobItem => ({ id, title: `Film ${id}`, mediaType: "film", originalTitle: null, releaseYear: 2000, platformCode: null, sourceExternalId: null, sourceProvider: null });
function fixture() {
  const items = [item(1), item(2), item(3)];
  let checkpoint = createMetadataBackfillCheckpoint(items);
  const calls: string[] = [];
  let failDetails = true;
  const context: MetadataJobContext = {
    async searchTitles(input) {
      calls.push(`search:${input.query}`);
      if (input.query === "Film 1") return { candidates: [], error: null };
      return { candidates: [{ id: "tmdb:200", provider: "tmdb", externalId: "200", mediaType: "film", title: input.query,
        originalTitle: null, releaseYear: 2000, coverUrl: null, description: null, sourceUrl: null } as MediaTitleCandidate], error: null };
    },
    async fetchTitleMetadata(input) {
      calls.push(`details:${input.externalId}`);
      if (failDetails) throw new Error("deferred");
      return { error: null, metadata: { externalId: input.externalId, facts: { overview: "ok" }, provider: "tmdb", sourceUrl: null } };
    },
  };
  const store: MetadataJobStore = {
    async markAttempt() {}, async logProviderFailure() {}, async upsert(input) { calls.push(`save:${input.mediaItemId}`); },
  };
  return {
    items, calls, context, store,
    get checkpoint() { return checkpoint; },
    allowDetails() { failDetails = false; },
    async run(selected = items) {
      return runResumableMetadataBackfill({ checkpoint: structuredClone(checkpoint), items: selected, context, store,
        save: async value => { checkpoint = parseMetadataBackfillCheckpoint(value)!; } });
    },
  };
}

test("quota deferrals resume the frozen batch without repeating completed searches or a chosen match", async () => {
  const f = fixture();
  await assert.rejects(f.run(), /deferred/);
  assert.deepEqual(f.checkpoint.completedIds, [1]);
  assert.equal(f.checkpoint.matches[0].mediaItemId, 2);
  await assert.rejects(f.run(), /deferred/);
  await assert.rejects(f.run(), /deferred/);
  assert.equal(f.calls.filter(call => call === "search:Film 1").length, 1);
  assert.equal(f.calls.filter(call => call === "search:Film 2").length, 1);
  f.allowDetails();
  const result = await f.run([...f.items, item(4)]);
  assert.equal(result.updated, 2);
  assert.equal(result.skipped, 1);
  assert.deepEqual(f.checkpoint.completedIds, [1, 2, 3]);
  assert.ok(!f.calls.includes("search:Film 4"));
  const before = f.calls.length;
  await f.run();
  assert.equal(f.calls.length, before);
});

test("a saved candidate is invalidated when the record's matching fields change", async () => {
  const f = fixture();
  await assert.rejects(f.run(), /deferred/);
  f.allowDetails();
  await f.run(f.items.map(item => item.id === 2 ? { ...item, title: "Changed film" } : item));
  assert.ok(f.calls.includes("search:Changed film"));
});

test("a failed checkpoint write stops before requesting metadata", async () => {
  const f = fixture();
  const checkpoint = createMetadataBackfillCheckpoint([item(2)]);
  let saves = 0;
  await assert.rejects(runResumableMetadataBackfill({ checkpoint, items: [item(2)], context: f.context, store: f.store,
    save: async () => { if (++saves === 2) throw new Error("lease-lost"); } }), /lease-lost/);
  assert.deepEqual(f.calls, ["search:Film 2"]);
});

test("transient failures remain in the batch for retry, while later successes do not repeat", async () => {
  const f = fixture();
  f.context.searchTitles = async input => {
    f.calls.push(`search:${input.query}`);
    if (input.query === "Film 1") return { candidates: [], error: "provider-unavailable" };
    return { candidates: [], error: null };
  };
  const first = await f.run();
  assert.equal(first.retryableFailed, 1);
  assert.deepEqual(f.checkpoint.completedIds, [2, 3]);
  assert.equal(f.checkpoint.result.retryableFailed, 0);
  f.context.searchTitles = async input => { f.calls.push(`search:${input.query}`); return { candidates: [], error: null }; };
  const result = await f.run();
  assert.equal(result.retryableFailed, 0);
  assert.equal(result.skipped, 3);
  assert.equal(f.calls.filter(call => call === "search:Film 2").length, 1);
});

test("records removed or opted out since the initial selection do not block progress", async () => {
  const f = fixture();
  f.allowDetails();
  const result = await f.run([item(3)]);
  assert.equal(result.skipped, 2);
  assert.equal(result.updated, 1);
  assert.deepEqual(f.checkpoint.completedIds, [1, 2, 3]);
});

test("checkpoint validation accepts old jobs and rejects malformed or unbounded progress", () => {
  assert.equal(parseMetadataBackfillCheckpoint(undefined), undefined);
  const checkpoint = createMetadataBackfillCheckpoint([item(1)]);
  assert.deepEqual(parseMetadataBackfillCheckpoint(checkpoint), checkpoint);
  for (const invalid of [null, {}, { ...checkpoint, itemIds: [1, 1] }, { ...checkpoint, completedIds: [2] },
    { ...checkpoint, itemIds: Array.from({ length: 201 }, (_, i) => i + 1) },
    { ...checkpoint, matches: [{ mediaItemId: 2, provider: "tmdb", externalId: "1", matchKey: "test" }] },
    { ...checkpoint, result: { ...checkpoint.result, updated: 1000 } }]) {
    assert.throws(() => parseMetadataBackfillCheckpoint(invalid), /INVALID_METADATA_BACKFILL_CHECKPOINT/);
  }
});

test("one-request-per-window throttling reproduces the old search loop and the checkpoint breaks it", async () => {
  const { runMetadataBackfill } = await import("../src/lib/media/metadata-jobs");
  const f = fixture();
  const selected = [item(2)];
  let slotUsed = false;
  const search = f.context.searchTitles;
  f.context.searchTitles = async input => { slotUsed = true; return search(input); };
  f.context.fetchTitleMetadata = async input => {
    if (slotUsed) throw new Error("provider-rate-limit");
    f.calls.push(`http-details:${input.externalId}`);
    slotUsed = true;
    return { error: null, metadata: { provider: "tmdb", externalId: input.externalId, facts: { overview: "ok" }, sourceUrl: null } };
  };
  // Before the fix each resumed execution spends the new window on search again.
  for (let attempt = 0; attempt < 4; attempt++) {
    slotUsed = false;
    await assert.rejects(runMetadataBackfill({ items: selected, context: f.context, store: f.store }), /provider-rate-limit/);
  }
  assert.equal(f.calls.filter(call => call === "search:Film 2").length, 4);
  assert.ok(!f.calls.some(call => call.startsWith("http-details:")));

  // With durable progress the next window is available for details, so the batch completes.
  f.calls.length = 0;
  let checkpoint = createMetadataBackfillCheckpoint(selected);
  const run = () => runResumableMetadataBackfill({ checkpoint: structuredClone(checkpoint), items: selected, context: f.context, store: f.store,
    save: async value => { checkpoint = value; } });
  slotUsed = false;
  await assert.rejects(run(), /provider-rate-limit/);
  slotUsed = false;
  const result = await run();
  assert.equal(result.updated, 1);
  assert.equal(f.calls.filter(call => call === "search:Film 2").length, 1);
  assert.equal(f.calls.filter(call => call === "http-details:200").length, 1);
});
