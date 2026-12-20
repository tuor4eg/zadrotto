import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildJobRunValues, getJobScheduling, JOB_SCHEDULING_POLICY, type JobQueue, type JobPriority } from "../src/lib/jobs/scheduling";
import { getJobExecutionContext, withJobExecutionContext } from "../src/lib/jobs/execution-context";

const fixed: Array<{ queue: JobQueue; priority: JobPriority; types: string[] }> = [
  { queue: "critical", priority: 2, types: ["auth.email-outbox-delivery", "notifications.transport-delivery", "provider.quota-alerts", "domain-events.dispatch"] },
  { queue: "interactive", priority: 2, types: ["moderation.auto-check", "media.musicbrainz-discography", "media.musicbrainz-work-import", "media.creator-request-apply", "media.genre-request-apply", "media.platform-request-apply", "media.genre-series-apply"] },
  { queue: "interactive", priority: 1, types: ["tier-lists.preview-generate", "media.creator-image-fill", "media.creator-image-refresh", "media.anilist-creator-approve", "media.tmdb-director-approve", "media.tmdb-company-approve", "media.game-company-enrich", "media.editorial-summary-generate"] },
  { queue: "background", priority: 2, types: ["admin.export-generate", "classification.apply", "classification.rollback", "media.musicbrainz-discography-cleanup"] },
  { queue: "background", priority: 1, types: ["auth.cleanup", "jobs.cleanup-history", "admin.export-cleanup", "tier-lists.preview-cleanup", "media.rating-stats-reconcile", "reputation.promote-trusted", "quiz.finalize-guess-all"] },
  { queue: "background", priority: 0, types: ["media.musicbrainz-tracklists", "media.tmdb-season-episodes", "media.musicbrainz-discography-backfill", "reviews.body-length-backfill", "media.creator-name-localization", "media.comic-vine-issue-creators", "media.creator-images-backfill", "media.platform-logos-sync", "media.cover-thumbnails-backfill", "media.covers-reconcile", "media.creator-images-reconcile", "media.metadata-refresh", "media.anime-shikimori-backfill", "media.editorial-summary-sweep", "achievements.backfill", "reputation.initialize", "wikidata.refresh-external-ids", "collection-import.kinopoisk"] },
];
const dynamic = ["media.title-part-poster", "media.metadata-backfill", "provider.snapshots", "media.creator-fields-fill", "media.creator-request-auto-approve"];

test("all registered job types have an explicit product scheduling policy", async () => {
  const expected = [...fixed.flatMap(group => group.types), ...dynamic].sort();
  assert.equal(expected.length, 53);
  assert.deepEqual(Object.keys(JOB_SCHEDULING_POLICY).sort(), expected);
  const { jobHandlerRegistry } = await import("../src/lib/jobs/handlers");
  assert.deepEqual(jobHandlerRegistry.list().map(handler => handler.type).sort(), expected);
  for (const { queue, priority, types } of fixed) {
    for (const type of types) assert.deepEqual(getJobScheduling({ type, payload: {}, source: "manual" }), { queue, priority }, type);
  }
  assert.throws(() => getJobScheduling({ type: "future.unclassified", payload: {} }), /UNKNOWN_JOB_SCHEDULING_POLICY/);
});

test("point work is interactive while scans, batches and MusicBrainz poster work stay in background", () => {
  const schedule = (type: string, payload: Record<string, unknown>, queue: JobQueue, priority: JobPriority) => assert.deepEqual(getJobScheduling({ type, payload }), { queue, priority });
  schedule("media.metadata-backfill", { mediaItemId: 7 }, "interactive", 2);
  for (const payload of [{}, { mediaItemId: 0 }, { mediaItemId: "7" }]) schedule("media.metadata-backfill", payload, "background", 0);
  for (const key of ["mediaItemIds", "creatorIds", "bindingIds", "profileTargets"]) {
    schedule("provider.snapshots", { [key]: [7] }, "interactive", 1);
    schedule("provider.snapshots", { [key]: [7, 8] }, "background", 0);
  }
  schedule("provider.snapshots", { mediaItemIds: [7], creatorIds: [8] }, "background", 0);
  schedule("provider.snapshots", {}, "background", 0);
  schedule("media.creator-fields-fill", { creatorIds: [7] }, "interactive", 1);
  schedule("media.creator-fields-fill", { creatorIds: [7, 8] }, "background", 0);
  schedule("media.creator-request-auto-approve", { requestIds: [7, 8] }, "interactive", 1);
  schedule("media.creator-request-auto-approve", {}, "background", 0);
  schedule("media.title-part-poster", { imageUrl: "https://image.tmdb.org/t/p/w500/image.jpg" }, "interactive", 1);
  schedule("media.title-part-poster", { source: { provider: "musicbrainz" }, imageUrl: "https://image.tmdb.org/t/p/w500/image.jpg" }, "background", 0);
  schedule("media.title-part-poster", { imageUrl: "https://image.tmdb.org.evil/image.jpg" }, "background", 0);
});

test("background execution propagates across awaits and cannot promote children through another branch", async () => {
  assert.equal(getJobExecutionContext(), undefined);
  await Promise.all([
    withJobExecutionContext({ type: "media.metadata-backfill", queue: "background", priority: 0 }, async () => {
      await Promise.resolve();
      assert.deepEqual(getJobScheduling({ type: "media.creator-image-fill", payload: {} }), { queue: "background", priority: 0 });
      assert.deepEqual(getJobScheduling({ type: "media.metadata-backfill", payload: { mediaItemId: 7 } }), { queue: "background", priority: 0 });
      assert.deepEqual(getJobScheduling({ type: "auth.cleanup", payload: {} }), { queue: "background", priority: 1 });
      assert.deepEqual(getJobScheduling({ type: "classification.apply", payload: {} }), { queue: "background", priority: 2 });
      for (const type of fixed[0].types) assert.deepEqual(getJobScheduling({ type, payload: {} }), { queue: "critical", priority: 2 });
    }),
    withJobExecutionContext({ type: "moderation.auto-check", queue: "interactive", priority: 2 }, async () => {
      await Promise.resolve();
      assert.deepEqual(getJobScheduling({ type: "media.creator-image-fill", payload: {} }), { queue: "interactive", priority: 1 });
    }),
  ]);
  assert.equal(getJobExecutionContext(), undefined);
  assert.throws(() => withJobExecutionContext({ type: "auth.cleanup", queue: "background", priority: 1 }, () => { throw new Error("context-failure"); }), /context-failure/);
  assert.equal(getJobExecutionContext(), undefined);
});

test("the builder supplies scheduling on every creation and preserves deliberate retry policy", () => {
  const now = new Date("2030-01-02T00:00:00.000Z");
  const input = { type: "media.metadata-backfill", payload: { mediaItemId: 7, checkpoint: { processed: 3 } }, source: "event" as const, maxAttempts: 3, timeoutSeconds: 60, retryBaseSeconds: 1, retryMaxSeconds: 10 };
  const value = buildJobRunValues(input, now);
  assert.deepEqual([value.queue, value.priority, value.availableAt, value.scheduledFor, value.jobId, value.retryOfRunId, value.createdByAdminId], ["interactive", 2, now, now, null, null, null]);
  assert.equal(value.payload, input.payload);
  const retry = buildJobRunValues({ ...input, queue: "background", priority: 1, retryOfRunId: 99 }, now);
  assert.deepEqual([retry.queue, retry.priority, retry.retryOfRunId, retry.payload], ["background", 1, 99, input.payload]);
  assert.throws(() => buildJobRunValues({ ...input, queue: "background" }, now), /INVALID_JOB_SCHEDULING/);
  assert.deepEqual(getJobScheduling({ type: "auth.email-outbox-delivery", payload: {}, queue: "critical", priority: 0 }), { queue: "critical", priority: 0 });
  assert.throws(() => getJobScheduling({ type: "auth.email-outbox-delivery", payload: {}, queue: "background", priority: 0 }), /INVALID_JOB_SCHEDULING/);
  assert.deepEqual(getJobScheduling({ type: "media.title-part-poster", payload: { source: { provider: "musicbrainz" } }, queue: "background", priority: 2 }), { queue: "background", priority: 2 });
  assert.throws(() => getJobScheduling({ type: "media.title-part-poster", payload: { source: { provider: "musicbrainz" } }, queue: "interactive", priority: 2 }), /INVALID_JOB_SCHEDULING/);
});
