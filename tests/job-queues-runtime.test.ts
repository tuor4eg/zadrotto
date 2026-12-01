import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import postgres from "postgres";

// Explicit disposable, fully migrated application database only. Never uses DATABASE_URL as a fallback.
const databaseUrl = process.env.JOB_QUEUES_TEST_DATABASE_URL;

test("queue migration keeps terminal history nullable and coalesces duplicate collector leases atomically", { skip: !databaseUrl }, async () => {
  const schema = `job_queue_migration_${process.pid}_${Date.now()}`;
  const url = new URL(databaseUrl!); url.searchParams.set("options", `-c search_path=${schema},public`);
  const sql = postgres(url.toString(), { max: 1, onnotice() {} });
  try {
    await sql.unsafe(`CREATE SCHEMA ${schema}`);
    for (const name of ["jobs", "job_runs"]) await sql.unsafe(`CREATE TABLE ${schema}.${name} (LIKE public.${name} INCLUDING ALL)`);
    await sql.unsafe("ALTER TABLE job_runs DROP COLUMN IF EXISTS queue CASCADE, DROP COLUMN IF EXISTS priority CASCADE");
    const singletonIndexes = await sql`SELECT indexname FROM pg_indexes WHERE schemaname=${schema} AND tablename='job_runs' AND indexdef LIKE '%musicbrainz-tracklists%'`;
    for (const row of singletonIndexes) await sql.unsafe(`DROP INDEX ${schema}."${row.indexname}"`);
    await sql.unsafe(`DROP INDEX IF EXISTS ${schema}.job_runs_queue_idx`);
    await sql.unsafe(`CREATE INDEX job_runs_queue_idx ON ${schema}.job_runs(available_at,id) WHERE status='queued'`);
    await sql`INSERT INTO jobs(id,code,type,cron_expression,next_run_at) VALUES(10,'migration-collector','media.musicbrainz-tracklists','*/5 * * * *',now())`;
    const values: Array<[number, string, string, number | null, Record<string, unknown>]> = [
      [100, "media.musicbrainz-tracklists", "queued", 10, { checkpoint: { processed: 8 } }],
      [101, "media.musicbrainz-tracklists", "running", 10, { checkpoint: { processed: 2 } }],
      [102, "legacy.unknown", "failed", null, { historical: true }],
      [103, "legacy.unknown", "queued", null, {}],
      [104, "domain-events.dispatch", "queued", null, {}],
      [105, "media.metadata-backfill", "queued", null, { mediaItemId: 7 }],
      [106, "media.genre-request-apply", "queued", null, { requestId: 7 }],
      [107, "media.title-part-poster", "queued", null, { imageUrl: "https://image.tmdb.org/t/p/w500/a.jpg" }],
      [108, "admin.export-generate", "queued", null, {}],
    ];
    for (const [id, type, status, jobId, payload] of values) {
      await sql`INSERT INTO job_runs(id,job_id,type,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds,created_at,lock_token,locked_by,locked_at,lock_expires_at)
        VALUES(${id},${jobId},${type},${sql.json(payload as postgres.JSONValue)},'event',${status},now(),now(),3,60,1,10,${new Date(Date.UTC(2020, 0, id - 99))},${status === "running" ? "old-worker" : null},${status === "running" ? "worker" : null},now(),now()+interval '1 hour')`;
    }
    await sql.begin(async tx => {
      for (const statement of readFileSync("drizzle/0028_job_queues.sql", "utf8").split("--> statement-breakpoint")) await tx.unsafe(statement);
    });
    const rows = await sql`SELECT id,status,queue,priority,payload,error_code,lock_token,locked_by,locked_at,lock_expires_at FROM job_runs ORDER BY id`;
    const row = (id: number) => rows.find(value => value.id === id)!;
    assert.deepEqual([row(100).status, row(100).queue, row(100).priority, row(100).payload], ["queued", "background", 0, { checkpoint: { processed: 8 } }]);
    assert.deepEqual([row(101).status, row(101).error_code, row(101).payload], ["cancelled", "job-run-coalesced", { checkpoint: { processed: 2 }, coalescedIntoRunId: 100 }]);
    assert.deepEqual([row(101).lock_token, row(101).locked_by, row(101).locked_at, row(101).lock_expires_at], [null, null, null, null]);
    assert.deepEqual([row(102).queue, row(102).priority, row(102).payload], [null, null, { historical: true }]);
    for (const id of [103, 105, 107]) assert.deepEqual([row(id).queue, row(id).priority], ["background", 0]);
    assert.deepEqual([row(104).queue, row(104).priority], ["critical", 2]);
    assert.deepEqual([row(106).queue, row(106).priority], ["interactive", 2]);
    assert.deepEqual([row(108).queue, row(108).priority], ["background", 2]);
    await assert.rejects(sql`UPDATE job_runs SET queue=NULL,priority=NULL WHERE id=100`);
    await assert.rejects(sql`UPDATE job_runs SET priority=3 WHERE id=100`);
    await assert.rejects(sql`UPDATE job_runs SET status='queued' WHERE id=102`);
    await assert.rejects(sql`UPDATE job_runs SET status='queued' WHERE id=101`);
    assert.equal((await sql`SELECT enabled FROM jobs WHERE id=10`)[0].enabled, true);
  } finally {
    await sql.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await sql.end();
  }
});

test("queue workers fence claims, order priorities fairly and preserve scheduling through retries", { skip: !databaseUrl }, async t => {
  const previousUrl = process.env.DATABASE_URL;
  const schema = `job_queue_runtime_${process.pid}_${Date.now()}`;
  const url = new URL(databaseUrl!);
  url.searchParams.set("options", `-c search_path=${schema},public`);
  process.env.DATABASE_URL = url.toString();
  const sql = postgres(url.toString(), { max: 4, onnotice() {} });
  await sql.unsafe(`CREATE SCHEMA ${schema}`);
  for (const name of ["jobs", "job_runs"]) await sql.unsafe(`CREATE TABLE ${schema}.${name} (LIKE public.${name} INCLUDING ALL)`);
  const appDb = await import("../src/db");
  const queries = await import("../src/db/queries/jobs");
  const ids: number[] = [], jobIds: number[] = [];
  const now = new Date("2030-01-02T12:00:00.000Z");
  type Queue = "critical" | "interactive" | "background";
  const fixture = async (queue: Queue, priority: 0 | 1 | 2, options: { availableAt?: Date; status?: string; type?: string; payload?: Record<string, unknown> } = {}) => {
    const [row] = await sql`INSERT INTO job_runs(type,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds,queue,priority)
      VALUES(${options.type ?? "test.queue"},${sql.json((options.payload ?? {}) as postgres.JSONValue)},'manual',${options.status ?? "queued"},${now},${options.availableAt ?? now},3,60,1,10,${queue},${priority}) RETURNING id`;
    ids.push(row.id);
    return row.id as number;
  };
  const claim = (queue: Queue) => queries.claimNextJobRun({ queue, lockedBy: `test-${queue}`, now });
  const clear = async () => {
    if (ids.length) { await sql`DELETE FROM job_runs WHERE id IN ${sql(ids)}`; ids.length = 0; }
    if (jobIds.length) { await sql`DELETE FROM jobs WHERE id IN ${sql(jobIds)}`; jobIds.length = 0; }
  };
  t.afterEach(clear);
  try {
    await t.test("each queue claims only its own due work and never borrows a different queue", async () => {
      const background = await fixture("background", 2), interactive = await fixture("interactive", 1), critical = await fixture("critical", 0);
      const future = await fixture("interactive", 2, { availableAt: new Date(now.getTime() + 1) });
      const [a, b, c] = await Promise.all([claim("critical"), claim("interactive"), claim("background")]);
      assert.deepEqual([a?.id, b?.id, c?.id], [critical, interactive, background]);
      assert.ok([a, b, c].every(run => run?.status === "running" && run.attempts === 1 && run.lockToken));
      assert.equal(await claim("interactive"), null);
      assert.equal((await sql`SELECT status FROM job_runs WHERE id=${future}`)[0].status, "queued");
      assert.equal(await claim("critical"), null);
      assert.equal(await claim("background"), null);
    });

    await t.test("high priority leads recent work while waiting thirty minutes prevents starvation", async () => {
      const low = await fixture("interactive", 0), normal = await fixture("interactive", 1), high = await fixture("interactive", 2);
      assert.deepEqual([(await claim("interactive"))?.id, (await claim("interactive"))?.id, (await claim("interactive"))?.id], [high, normal, low]);
      const old = await fixture("background", 0, { availableAt: new Date(now.getTime() - 30 * 60 * 1000) });
      const freshHigh = await fixture("background", 2);
      assert.equal((await claim("background"))?.id, old);
      assert.equal((await claim("background"))?.id, freshHigh);
      const underThirty = await fixture("interactive", 0, { availableAt: new Date(now.getTime() - 30 * 60 * 1000 + 1) });
      const recentHigh = await fixture("interactive", 2);
      assert.equal((await claim("interactive"))?.id, recentHigh);
      assert.equal((await claim("interactive"))?.id, underThirty);
    });

    await t.test("a locked candidate is skipped and concurrent workers cannot claim the same run", async () => {
      const first = await fixture("interactive", 1), second = await fixture("interactive", 1);
      await sql.begin(async tx => {
        await tx`SELECT id FROM job_runs WHERE id=${first} FOR UPDATE`;
        assert.equal((await claim("interactive"))?.id, second);
      });
      assert.equal((await claim("interactive"))?.id, first);
      const concurrent = await fixture("background", 1);
      const results = await Promise.all([claim("background"), claim("background"), claim("background")]);
      assert.deepEqual(results.filter(Boolean).map(run => run!.id), [concurrent]);
    });

    await t.test("priority updates serialize with claiming and are rejected after a run starts", async () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const id = await fixture("interactive", 0);
        const [updated, claimed] = await Promise.all([
          queries.changeQueuedJobRunPriority({ id, priority: 2 }, now), claim("interactive"),
        ]);
        assert.equal(claimed?.id, id);
        assert.equal(claimed?.priority, updated ? 2 : 0);
        assert.equal(await queries.changeQueuedJobRunPriority({ id, priority: 1 }, now), null);
        assert.equal((await sql`SELECT priority FROM job_runs WHERE id=${id}`)[0].priority, claimed!.priority);
      }
      await assert.rejects(queries.changeQueuedJobRunPriority({ id: ids[0], priority: 3 as never }, now));
    });

    await t.test("manual retry, automatic requeue and expired-lease recovery preserve queue, priority and checkpoint", async () => {
      const payload = { checkpoint: { processed: 7 }, mediaItemId: 123 };
      const failedId = await fixture("background", 2, { status: "failed", type: "media.metadata-backfill", payload });
      const retried = await queries.retryFailedJobRun(failedId, null, now);
      assert.ok(retried); ids.push(retried.id);
      assert.deepEqual([retried.queue, retried.priority, retried.retryOfRunId, retried.payload], ["background", 2, failedId, payload]);
      const claimed = await claim("background");
      assert.equal(claimed?.id, retried.id);
      const requeued = await queries.requeueJobRun({ id: claimed!.id, lockToken: claimed!.lockToken!, errorCode: "test-retry", errorMessage: "Test", now });
      assert.deepEqual([requeued?.queue, requeued?.priority, requeued?.payload], ["background", 2, payload]);
      await sql`UPDATE job_runs SET status='running',lock_token='expired',lock_expires_at=${new Date(now.getTime() - 1)},attempts=1 WHERE id=${retried.id}`;
      await queries.recoverExpiredJobRuns(100, now);
      const [recovered] = await sql`SELECT status,queue,priority,payload,lock_token,attempts FROM job_runs WHERE id=${retried.id}`;
      assert.deepEqual(recovered, { status: "queued", queue: "background", priority: 2, payload, lock_token: null, attempts: 1 });
      for (const fixed of [{ type: "auth.email-outbox-delivery", queue: "critical" as const, priority: 0 as const, payload: {} }, { type: "media.title-part-poster", queue: "background" as const, priority: 2 as const, payload: { source: { provider: "musicbrainz" } } }]) {
        const sourceId = await fixture(fixed.queue, fixed.priority, { ...fixed, status: "failed" });
        const retry = await queries.retryFailedJobRun(sourceId, null, now);
        assert.ok(retry); ids.push(retry.id);
        assert.deepEqual([retry.queue, retry.priority, retry.payload], [fixed.queue, fixed.priority, fixed.payload], "a fixed queue does not erase an administrator's stored priority on retry");
      }
    });

    await t.test("duplicate schedules for a singleton MusicBrainz collector create one active run", async () => {
      for (let i = 0; i < 1; i++) {
        const [job] = await sql`INSERT INTO jobs(code,type,payload,cron_expression,next_run_at,enabled,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds)
          VALUES(${`queue-test-${randomUUID()}`},'media.musicbrainz-tracklists','{"limit":25}'::jsonb,'*/5 * * * *',${now},true,3,300,1,10) RETURNING id`;
        jobIds.push(job.id);
      }
      const next = new Date(now.getTime() + 300000);
      const results = await Promise.all([
        queries.claimDueScheduledJobs({ limit: 100, now, getNextRunAt: () => next }),
        queries.claimDueScheduledJobs({ limit: 100, now, getNextRunAt: () => next }),
      ]);
      const created = results.flat().filter(run => jobIds.includes(run.jobId!));
      ids.push(...created.map(run => run.id));
      assert.equal(created.length, 1);
      assert.equal(created[0].queue, "background");
      assert.equal((await sql`SELECT count(*)::int count FROM job_runs WHERE type='media.musicbrainz-tracklists' AND status IN ('queued','running')`)[0].count, 1);
      assert.ok((await sql`SELECT next_run_at FROM jobs WHERE id IN ${sql(jobIds)}`).every(job => job.next_run_at.getTime() === next.getTime()));
      await sql`UPDATE jobs SET next_run_at=${now} WHERE id IN ${sql(jobIds)}`;
      assert.deepEqual(await queries.claimDueScheduledJobs({ limit: 100, now, getNextRunAt: () => next }), []);
      assert.equal((await sql`SELECT count(*)::int count FROM job_runs WHERE job_id=${jobIds[0]} AND status IN ('queued','running')`)[0].count, 1);
    });
    await t.test("unsupported schedules are disabled without rolling back valid work in the same tick", async () => {
      const created: Array<{ id: number; type: string }> = [];
      for (const type of ["obsolete.unknown-job", "media.tmdb-person-avatar", "auth.cleanup"]) {
        const [job] = await sql`INSERT INTO jobs(code,type,payload,cron_expression,next_run_at,enabled,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds)
          VALUES(${`queue-test-${randomUUID()}`},${type},'{"manual":"preserve"}'::jsonb,'*/5 * * * *',${now},true,3,300,1,10) RETURNING id`;
        jobIds.push(job.id); created.push({ id: job.id, type });
      }
      const warnings: unknown[][] = [], originalWarn = console.warn;
      let runs: Awaited<ReturnType<typeof queries.claimDueScheduledJobs>>;
      try {
        console.warn = (...args) => { warnings.push(args); };
        runs = await queries.claimDueScheduledJobs({ limit: 100, now, getNextRunAt: () => new Date(now.getTime() + 300000) });
      } finally { console.warn = originalWarn; }
      ids.push(...runs.map(run => run.id));
      assert.deepEqual(runs.map(run => run.type), ["auth.cleanup"]);
      assert.deepEqual([runs[0].queue, runs[0].priority], ["background", 1]);
      assert.equal(warnings.length, 2);
      for (const job of created) {
        const [stored] = await sql`SELECT enabled,payload FROM jobs WHERE id=${job.id}`;
        assert.equal(stored.enabled, job.type === "auth.cleanup");
        assert.deepEqual(stored.payload, { manual: "preserve" });
      }
    });
  } finally {
    await clear();
    await sql.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await sql.end();
    await appDb.getDbClient().end();
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  }
});
