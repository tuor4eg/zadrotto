import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDiscographyPayload, parseDiscographyBackfillPayload } from "@/lib/providers/musicbrainz-discography-model";
import { runMusicBrainzDiscography } from "@/lib/providers/musicbrainz-discography-job";
import type { MusicBrainzAlbumSummary } from "@/lib/providers/musicbrainz-adapter";
import { JobError } from "@/lib/jobs/types";
const artistMbid = "0944e98f-0b9f-4574-babc-7badf4cd0f74";
const group = "00000000-0000-0000-0000-000000000001";
const payload = { mediaItemId: 7, artistMbid };
const guard = { runId: 100, lockToken: "lease" };
const signal = () => new AbortController().signal;
test("discography payloads bound batches, IDs, cursor dates and checkpoints", () => {
  assert.deepEqual(parseDiscographyPayload(payload), payload);
  assert.deepEqual(parseDiscographyBackfillPayload({}), { batchSize: 25 });
  for (const value of [null, {}, { ...payload, artistMbid: "bad" }, { ...payload, mediaItemId: 0 }, { ...payload, unknown: true }, { ...payload, checkpoint: { processed: -1 } }]) assert.throws(() => parseDiscographyPayload(value));
  for (const value of [null, [], { batchSize: 101 }, { batchSize: -1 }, { checkpoint: { afterId: 8, throughId: 3, processed: 0, enqueued: 0 } }]) assert.throws(() => parseDiscographyBackfillPayload(value));
  const checkpoint = { cursor: { date: "2001-02", id: group }, processed: 50, editionWarnings: 1, complete: false };
  assert.deepEqual(parseDiscographyPayload({ ...payload, checkpoint }).checkpoint, checkpoint);
  assert.throws(() => parseDiscographyPayload({ ...payload, checkpoint: { ...checkpoint, cursor: { date: "bad", id: group } } }));
});
test("one page uses official SQL and commits its continuation in the same import request", async () => {
  const cursor = { date: "2001", id: group };
  const calls: string[] = [];
  const album = { id: group, name: "EP", release_status: "Official", release_mbid: group } as MusicBrainzAlbumSummary;
  await assert.rejects(runMusicBrainzDiscography(payload, guard, signal(), {
    source: async () => ({ mediaType: "music", provider: "musicbrainz", artistMbid }),
    albums: async (_id, options) => { assert.equal(options?.officialOnly, true); calls.push("read"); return { albums: [album], nextCursor: cursor }; },
    apply: async input => { calls.push("apply"); assert.deepEqual(input.releaseGroupMbids, [group]); assert.equal(input.jobGuard, guard);
      assert.deepEqual(input.checkpoint, { ...payload, checkpoint: { cursor, processed: 1, editionWarnings: 0, complete: false } }); return [10]; },
  }), error => error instanceof JobError && error.code === "discography-continue");
  assert.deepEqual(calls, ["read", "apply"]);
});
test("resume, incomplete edition warning and final empty page remain idempotent", async () => {
  const previous = { cursor: { date: "2001", id: group }, processed: 50, editionWarnings: 0, complete: false };
  let saved: Record<string, unknown> | undefined;
  await runMusicBrainzDiscography({ ...payload, checkpoint: previous }, guard, signal(), {
    source: async () => ({ mediaType: "music", provider: "musicbrainz", artistMbid }),
    albums: async (_id, options) => { assert.deepEqual(options?.cursor, previous.cursor); return { albums: [{ id: group, release_status: "Bootleg" } as MusicBrainzAlbumSummary], nextCursor: null }; },
    apply: async input => { saved = input.checkpoint; return [10]; },
  });
  assert.deepEqual(saved, { ...payload, checkpoint: { cursor: null, processed: 51, editionWarnings: 1, complete: true } });
  await runMusicBrainzDiscography({ ...payload, checkpoint: { cursor: null, processed: 51, editionWarnings: 1, complete: true } }, guard, signal(), {
    source: async () => ({ mediaType: "music", provider: "musicbrainz", artistMbid }), albums: async () => { throw new Error("must not query again"); },
  });
});
test("changed source, deletion, cancellation and read failure never apply a batch", async () => {
  let applied = false;
  for (const source of [undefined, { mediaType: "film", provider: "musicbrainz", artistMbid }, { mediaType: "music", provider: "musicbrainz", artistMbid: group }]) {
    await assert.rejects(runMusicBrainzDiscography(payload, guard, signal(), { source: async () => source,
      albums: async () => { throw new Error("should not read SQL"); }, apply: async () => { applied = true; return []; } }), /Источник/);
  }
  const controller = new AbortController(); controller.abort();
  await assert.rejects(runMusicBrainzDiscography(payload, guard, controller.signal));
  await assert.rejects(runMusicBrainzDiscography(payload, guard, signal(), {
    source: async () => ({ mediaType: "music", provider: "musicbrainz", artistMbid }), albums: async () => { throw new Error("MUSICBRAINZ_TIMEOUT"); },
    apply: async () => { applied = true; return []; },
  }), /MUSICBRAINZ_TIMEOUT/);
  assert.equal(applied, false);
});

test("only the bulk discography task is exposed as a manual admin operation", async () => {
  const { jobHandlerRegistry } = await import("@/lib/jobs/handlers");
  const single = jobHandlerRegistry.get("media.musicbrainz-discography");
  const bulk = jobHandlerRegistry.get("media.musicbrainz-discography-backfill");
  assert.equal(single.manualPlacement, "none"); assert.equal(single.schedulable, false);
  assert.equal(bulk.manualPlacement, "general"); assert.equal(bulk.schedulable, false);
  assert.deepEqual(bulk.parsePayload({}), { batchSize: 25 });
});
