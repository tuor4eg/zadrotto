import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import test from "node:test";

const testUrl = process.env.COLLECTION_IMPORT_TEST_DATABASE_URL;

test("import admission is atomic, charges cancellations/retries and protects alias resolution", { skip: !testUrl }, async t => {
  process.env.DATABASE_URL = testUrl!;
  process.env.DATABASE_MAX_CONNECTIONS = "8";
  const { getDbClient } = await import("../src/db");
  const queries = await import("../src/db/queries/collection-imports");
  const client = getDbClient();
  const marker = `import-limits-${crypto.randomUUID()}`;
  const authors = await client<{ id: number }[]>`insert into authors(code,name,access_profile_id)
    select ${marker} || n, ${marker}, (select min(id) from author_access_profiles) from generate_series(1,4) n returning id`;
  const [a, b, c, d] = authors.map(row => row.id);
  const [admin] = await client<{ id: number }[]>`insert into admin_users(login,password_hash) values(${marker},'fixture') returning id`;
  const [previous] = await client`select * from collection_import_settings where id=1`;
  t.after(async () => {
    await client`delete from job_runs where type='collection-import.kinopoisk' and payload->>'authorId' in (${String(a)},${String(b)},${String(c)},${String(d)})`;
    await client`delete from authors where code like ${marker + '%'}`;
    await client`delete from admin_activity_logs where admin_user_id=${admin.id}`;
    await client`delete from admin_users where id=${admin.id}`;
    await client`update collection_import_settings set enabled=${previous.enabled}, min_interval_minutes=${previous.min_interval_minutes},
      max_starts_per_day=${previous.max_starts_per_day}, max_concurrent_imports=${previous.max_concurrent_imports}, max_queued_imports=${previous.max_queued_imports} where id=1`;
    await client.end();
  });
  await queries.updateCollectionImportSettings(admin.id, { enabled: true, minIntervalMinutes: 30, maxStartsPerDay: 2, maxConcurrentImports: 2, maxQueuedImports: 2 });
  const now = new Date();
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const start = (authorId: number, minutes = 0) => queries.startCollectionImport(authorId, { profileId: "19439673" }, at(minutes));
  const starts = await Promise.all([start(a), start(a)]);
  assert.equal(starts.filter(row => row.kind === "ok").length, 1);
  assert.equal(starts.filter(row => row.kind === "active_import").length, 1);
  const first = starts.find(row => row.kind === "ok")!;
  assert.equal(await queries.cancelCollectionImport(a, first.id, now), "ok");
  assert.deepEqual(await start(a, 29), { kind: "rate_limited", retryAt: at(30).toISOString() });
  const second = await start(a, 30);
  assert.equal(second.kind, "ok");
  if (second.kind !== "ok") throw new Error("missing second import");
  await client`update job_runs set status='failed',finished_at=${at(30).toISOString()} where id=(select run_id from collection_imports where id=${second.id})`;
  const limited = await queries.startCollectionImport(a, { retryId: second.id }, at(60));
  assert.deepEqual(limited, { kind: "rate_limited", retryAt: at(1440).toISOString() });
  // Retrying application reuses the import ID, but still charges a new attempt.
  await client`update collection_imports set stage='applying' where id=${second.id}`;
  const retried = await queries.startCollectionImport(a, { retryId: second.id }, at(1440));
  assert.deepEqual(retried, { kind: "ok", id: second.id });
  const [{ count }] = await client<{ count: number }[]>`select count(*)::int count from collection_import_attempts where author_id=${a}`;
  assert.equal(count, 3);
  await queries.cancelCollectionImport(a, second.id, at(1440));

  // Reservations consume queue capacity before any external request can happen.
  const reservations = await Promise.all([queries.reserveCollectionImport(b, now), queries.reserveCollectionImport(c, now), queries.reserveCollectionImport(d, now)]);
  assert.equal(reservations.filter(row => row.kind === "ok").length, 2);
  assert.equal(reservations.filter(row => row.kind === "queue_full").length, 1);
  const reservedIndex = reservations.findIndex(row => row.kind === "ok");
  const reserved = reservations[reservedIndex];
  assert.equal(reserved.kind, "ok");
  if (reserved.kind !== "ok") throw new Error("no reservation");
  const owner = [b, c, d][reservedIndex];
  assert.equal((await queries.startCollectionImport(a, { profileId: "1", reservationId: reserved.id }, now)).kind, "reservation_expired");
  const consumed = await queries.startCollectionImport(owner, { profileId: "19439673", reservationId: reserved.id }, now);
  assert.equal(consumed.kind, "ok");
  assert.equal((await queries.startCollectionImport(owner, { profileId: "19439673", reservationId: reserved.id }, now)).kind, "reservation_expired");
  if (consumed.kind === "ok") await queries.cancelCollectionImport(owner, consumed.id, now);
  const pendingIndex = reservations.findIndex((row, i) => row.kind === "ok" && i !== reservedIndex);
  const pending = reservations[pendingIndex];
  if (pending.kind !== "ok") throw new Error("no second reservation");
  await queries.releaseCollectionImportReservation([b, c, d][pendingIndex], pending.id);
  assert.equal((await start([b, c, d][pendingIndex], 1)).kind, "rate_limited");
  // A long configured interval remains effective beyond the 24-hour quota window.
  await queries.updateCollectionImportSettings(admin.id, { enabled: true, minIntervalMinutes: 2880 });
  assert.deepEqual(await start(owner, 1441), { kind: "rate_limited", retryAt: at(2880).toISOString() });

  // Session locks protect execution across independent pooled connections.
  await queries.updateCollectionImportSettings(admin.id, { enabled: true, minIntervalMinutes: 1 });
  await client`delete from collection_import_attempts where author_id=${d}`;
  const task = await start(d);
  assert.equal(task.kind, "ok");
  if (task.kind !== "ok") throw new Error("no slot test import");
  const [run] = await client<{ id: number; lock_token: string }[]>`update job_runs set status='running',lock_token=${crypto.randomUUID()},lock_expires_at=now()+interval '5 minutes'
    where id=(select run_id from collection_imports where id=${task.id}) returning id,lock_token`;
  const { executeImportSlice } = await import("../src/lib/collection-import/background-job");
  const { JobError } = await import("../src/lib/jobs/types");
  const context = { payload: { importId: task.id, authorId: d }, runId: run.id, lockToken: run.lock_token,
    signal: new AbortController().signal, source: "event" as const, jobId: null, attempt: 1 };
  const entered = new Error("entered free slot");
  const dependencies = { async download(): Promise<never> { throw entered; }, async match(): Promise<never> { throw new Error("unexpected match"); } };
  const session = await client.reserve();
  try {
    await session`select pg_advisory_lock(hashtextextended('collection-import.background',0))`;
    await session`select pg_advisory_lock(hashtextextended('collection-import.background.1',0))`;
    await assert.rejects(executeImportSlice(context, dependencies), error => error instanceof JobError && error.code === "import-waiting");
    await session`select pg_advisory_unlock(hashtextextended('collection-import.background.1',0))`;
    await assert.rejects(executeImportSlice(context, dependencies), error => error === entered);
    await queries.updateCollectionImportSettings(admin.id, { enabled: true, maxConcurrentImports: 1 });
    await assert.rejects(executeImportSlice(context, dependencies), error => error instanceof JobError && error.code === "import-waiting");
    await session`select pg_advisory_unlock(hashtextextended('collection-import.background',0))`;
    await assert.rejects(executeImportSlice(context, dependencies), error => error === entered);
  } finally {
    await session`select pg_advisory_unlock_all()`;
    session.release();
  }

  const plans = await client`explain (analyze,buffers) select created_at,pending_until from collection_import_attempts
    where author_id=${a} and created_at > ${new Date(now.getTime() - 86400000).toISOString()} order by created_at desc limit 2`;
  const queuedPlan = await client`explain (analyze,buffers) select id from job_runs where type='collection-import.kinopoisk' and status='queued' limit 2`;
  const pendingPlan = await client`explain (analyze,buffers) select id from collection_import_attempts where pending_until > ${now.toISOString()} limit 2`;
  t.diagnostic([...plans,...queuedPlan,...pendingPlan].map(row => row['QUERY PLAN']).join('\n'));
});
