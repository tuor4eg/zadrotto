import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
const url = process.env.MUSICBRAINZ_ALBUM_IMPORT_TEST_DATABASE_URL;
test("discography queue serializes duplicates and the bulk task resumes with fenced checkpoints", { skip: !url }, async () => {
  process.env.DATABASE_URL = url!;
  const sql = postgres(url!, { max: 2, onnotice() {} });
  const { db, getDbClient } = await import("../src/db");
  const { enqueueMusicBrainzDiscography } = await import("../src/db/queries/musicbrainz-discography");
  const { musicBrainzDiscographyBackfillHandler } = await import("../src/lib/providers/musicbrainz-discography-job");
  const { JobError } = await import("../src/lib/jobs/types");
  const ids: number[] = [];
  let sweepRunId: number | undefined;
  try {
    const artists = [randomUUID(), randomUUID()];
    for (const artist of artists) {
      const [item] = await sql`INSERT INTO media_items(code,title,media_type) VALUES(${`discography-queue-${randomUUID()}`},'Artist','music') RETURNING id`;
      ids.push(item.id);
      await sql`INSERT INTO media_item_metadata(media_item_id,source_provider,source_external_id) VALUES(${item.id},'musicbrainz',${artist})`;
    }
    const results = await Promise.all([db.transaction(tx => enqueueMusicBrainzDiscography(tx, ids[0], artists[0])), db.transaction(tx => enqueueMusicBrainzDiscography(tx, ids[0], artists[0]))]);
    assert.deepEqual(results.sort(), [false, true]);
    assert.equal(await db.transaction(tx => enqueueMusicBrainzDiscography(tx, ids[0], randomUUID())), false);
    const initial = { batchSize: 1, checkpoint: { afterId: ids[0] - 1, throughId: ids[1], processed: 0, enqueued: 0 } };
    const [run] = await sql`INSERT INTO job_runs(type,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds,lock_token,lock_expires_at) VALUES('media.musicbrainz-discography-backfill',${sql.json(initial)},'manual','running',now(),now(),3,300,60,3600,'lease',now()+interval '5 minutes') RETURNING id`;
    sweepRunId = run.id;
    let payload = initial;
    for (let page = 0; page < 10; page++) {
      let complete = true;
      try { await musicBrainzDiscographyBackfillHandler.execute({ payload, runId: run.id, lockToken: "lease", signal: new AbortController().signal, attempt: 1, jobId: null, source: "manual" }); }
      catch (error) { if (!(error instanceof JobError) || error.code !== "discography-backfill-continue") throw error; complete = false; }
      payload = (await sql`SELECT payload FROM job_runs WHERE id=${run.id}`)[0].payload as typeof initial;
      if (complete) break;
    }
    assert.equal(payload.checkpoint.afterId, ids[1]);
    const children = await sql`SELECT payload FROM job_runs WHERE type='media.musicbrainz-discography' AND payload->>'mediaItemId' IN ${sql(ids.map(String))}`;
    assert.equal(children.length, 2);
    await sql`UPDATE job_runs SET lock_token='other-owner' WHERE id=${run.id}`;
    await assert.rejects(musicBrainzDiscographyBackfillHandler.execute({ payload, runId: run.id, lockToken: "lease", signal: new AbortController().signal, attempt: 1, jobId: null, source: "manual" }), /STALE_SNAPSHOT_JOB/);
  } finally {
    if (ids.length) {
      await sql`DELETE FROM job_runs WHERE payload->>'mediaItemId' IN ${sql(ids.map(String))}`;
      await sql`DELETE FROM media_items WHERE id IN ${sql(ids)}`;
    }
    if (sweepRunId) await sql`DELETE FROM job_runs WHERE id=${sweepRunId}`;
    await sql.end(); await getDbClient().end();
  }
});
