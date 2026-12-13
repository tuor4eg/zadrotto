import "./fixtures/server-runtime";

import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { execFile, fork } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { promisify } from "node:util";
import { votesPage } from "./fixtures/kinopoisk/background";

const testUrl = process.env.COLLECTION_IMPORT_TEST_DATABASE_URL;

test("background lifecycle persists checkpoints, yields the queue, fences workers and exposes owner-only previews", {
  skip: !testUrl, timeout: 120_000,
}, async (t) => {
  process.env.DATABASE_URL = testUrl!;
  process.env.DATABASE_MAX_CONNECTIONS = "3";
  process.env.SITE_URL = "https://gikoteka.test";
  process.env.ADMIN_SESSION_SECRET = "collection-import-integration-test";
  Object.defineProperty(globalThis, "AsyncLocalStorage", { value: AsyncLocalStorage, configurable: true });
  const { db, getDbClient } = await import("../src/db");
  const queries = await import("../src/db/queries/collection-imports");
  const jobs = await import("../src/db/queries/jobs");
  const { collectionImportHandler, executeImportSlice } = await import("../src/lib/collection-import/background-job");
  const { executeClaimedJobRun } = await import("../src/lib/jobs/worker");
  const { downloadSlice } = await import("../src/lib/collection-import/kinopoisk/download-slice");
  const { COLLECTION_RETENTION_MS, COLLECTION_IMPORT_JOB } = await import("../src/lib/collection-import/background-model");
  const client = getDbClient();
  const marker = `collection-test-${crypto.randomUUID()}`;
  const authors = await client<{ id: number }[]>`
    insert into authors (code, name, access_profile_id)
    select ${marker} || id, ${marker}, (select min(id) from author_access_profiles)
    from generate_series(1,2) as id returning id
  `;
  const [owner, other] = authors.map(({ id }) => id);
  const [admin] = await client<{ id: number }[]>`insert into admin_users (login,password_hash) values (${marker},'fixture') returning id`;
  t.after(async () => {
    await client`update collection_import_settings set enabled=false where id=1`;
    await client`delete from job_runs where type=${COLLECTION_IMPORT_JOB} and payload->>'authorId' in (${String(owner)}, ${String(other)})`;
    await client`delete from job_runs where payload->>'fixture'=${marker}`;
    await client`delete from authors where id in (${owner},${other})`;
    await client`delete from admin_activity_logs where admin_user_id=${admin.id}`;
    await client`delete from admin_users where id=${admin.id}`;
    await client.end();
  });
  const [{ createAuthorSession }, { AUTHOR_SESSION_COOKIE_NAME }, consent, { CURRENT_CONSENT_VERSION }, adminSession,
    { workAsyncStorage }, { workUnitAsyncStorage }, { createRequestStoreForAPI }, { NextRequest }, api, details, previewApi, settingsApi] = await Promise.all([
    import("../src/db/operations/author-auth"), import("../src/lib/auth/author-session"), import("../src/db/queries/personal-data-consent"),
    import("../src/lib/privacy/consent"), import("../src/lib/auth/admin-session"),
    import("next/dist/server/app-render/work-async-storage.external"), import("next/dist/server/app-render/work-unit-async-storage.external"),
    import("next/dist/server/async-storage/request-store"), import("next/server"),
    import("../src/app/api/collection-imports/route"), import("../src/app/api/collection-imports/[id]/route"),
    import("../src/app/api/collection-imports/[id]/results/route"), import("../src/app/api/admin/collection-imports/settings/route"),
  ]);
  const [ownerToken, otherToken] = await Promise.all([owner, other].map(async (authorId) => {
    await consent.acceptPersonalDataConsent(authorId, CURRENT_CONSENT_VERSION);
    const session = await createAuthorSession({ authorId, authMethod: "access_token" });
    return `${AUTHOR_SESSION_COOKIE_NAME}=${session.token}`;
  }));
  const [adminRow] = await client<{ session_invalidated_at: Date }[]>`select session_invalidated_at from admin_users where id=${admin.id}`;
  const adminToken = `${adminSession.ADMIN_SESSION_COOKIE_NAME}=${adminSession.createAdminSessionToken(admin.id, new Date(adminRow.session_invalidated_at).getTime())}`;
  function invoke(path: string, handler: (request: Request) => Promise<Response>, cookie = "", init?: RequestInit) {
    const url = new URL(path, process.env.SITE_URL);
    const request = new NextRequest(url, { ...init, headers: { cookie, ...init?.headers } });
    const tags = { tags: [], expirationsByCacheKind: new Map() };
    const storage = createRequestStoreForAPI(request, url, tags, undefined, undefined, undefined);
    return workAsyncStorage.run({ route: url.pathname } as Parameters<typeof workAsyncStorage.run>[0], () =>
      workUnitAsyncStorage.run(storage, () => handler(request)));
  }

  await client`update collection_import_settings set enabled=false where id=1`;
  const root = "/api/collection-imports";
  const request = { method: "POST", headers: { origin: process.env.SITE_URL, "content-type": "application/json" },
    body: JSON.stringify({ url: "https://www.kinopoisk.ru/user/19439673/" }) };
  const settingRequest = { ...request, method: "PATCH", body: JSON.stringify({ enabled: true }) };
  const start = async () => {
    await client`delete from collection_import_attempts where author_id=${owner}`;
    return queries.startCollectionImport(owner, { profileId: "19439673" });
  };
  assert.equal((await invoke(root, api.POST, "", request)).status, 401);
  assert.equal((await invoke(root, api.POST, ownerToken, { ...request, headers: { ...request.headers, origin: "https://other.test" } })).status, 403);
  assert.equal((await invoke(root, api.POST, ownerToken, request)).status, 503);
  assert.equal((await invoke("/api/admin/collection-imports/settings", settingsApi.PATCH, ownerToken, settingRequest)).status, 401);
  assert.equal((await invoke("/api/admin/collection-imports/settings", settingsApi.PATCH, adminToken, settingRequest)).status, 200);

  assert.equal((await client`select id from admin_activity_logs where admin_user_id=${admin.id} and action='collection-import.settings'`).length, 1);
  const concurrent = await Promise.all([invoke(root, api.POST, ownerToken, request), start()]);
  const created = await concurrent[0].json() as { id?: string; error?: string };
  const started = concurrent[0].status === 202 ? { id: created.id } : concurrent[1];
  assert.ok("id" in started && started.id);
  if (concurrent[0].status === 202) assert.equal(concurrent[1].kind, "active_import");
  else {
    assert.equal(concurrent[0].status, 409);
    assert.equal(created.error, "active_import");
  }
  assert.equal(await queries.getCollectionImport(other, started.id), null);
  const context = { params: Promise.resolve({ id: started.id }) };
  assert.equal((await invoke(`${root}/${started.id}`, (req) => details.GET(req, context), otherToken)).status, 404);
  const ownerResponse = await invoke(`${root}/${started.id}`, (req) => details.GET(req, context), ownerToken);
  assert.equal(ownerResponse.status, 200);
  assert.equal(ownerResponse.headers.get("cache-control"), "private, no-store");
  assert.doesNotMatch(JSON.stringify(await ownerResponse.json()), /lockToken|payload|runId/);
  assert.equal(await queries.cancelCollectionImport(other, started.id), "not_found");
  assert.equal((await queries.startCollectionImport(other, { retryId: started.id })).kind, "not_found");
  assert.equal((await queries.getCollectionImportResults(owner, started.id, 0)).kind, "not_ready");
  await queries.setCollectionImportEnabled(admin.id, false);
  assert.equal((await start()).kind, "disabled");

  const pages: number[] = [];
  let duplicateAt: number | undefined;
  let fixtureTotal = 3_000;
  const dependencies: NonNullable<Parameters<typeof executeImportSlice>[1]> = {
    download: (profile, checkpoint, signal) => downloadSlice(profile, checkpoint, signal, (onRequest) => async (_, page) => {
      onRequest?.(); pages.push(page);
      return { html: votesPage(fixtureTotal, page, duplicateAt), status: 200 };
    }),
    async match(entries) {
      return {
        requests: 0, durationMs: 0,
        results: entries.map((entry) => ({
          status: "external", method: "tmdb_id", candidate: {
            title: entry.title, originalTitle: null, releaseYear: 2024, mediaType: "film",
            externalId: entry.externalId, rawResponse: "private-fixture",
          },
        })),
      };
    },
  };
  const handler = { ...collectionImportHandler, execute: (context: Parameters<typeof executeImportSlice>[0]) => executeImportSlice(context, dependencies) };
  const tick = () => jobs.claimNextJobRun({ queue: "background", lockedBy: marker, now: new Date(Date.now() + 3000) });
  const work = async (run: NonNullable<Awaited<ReturnType<typeof tick>>>) => executeClaimedJobRun({ run, getHandler: () => handler });
  const first = await tick();
  assert.ok(first?.lockToken);
  await work(first);
  assert.equal(first.type, COLLECTION_IMPORT_JOB);
  assert.equal((await queries.getCollectionImport(owner, started.id))?.downloaded, 1000);
  assert.deepEqual(pages, [1, 2, 3, 4, 5]);
  assert.equal((await jobs.getJobRunById(first.id))?.attempts, 0);

  const unrelated = await jobs.createJobRun({
    type: "wikidata.refresh-external-ids", payload: { fixture: marker }, source: "event",
    maxAttempts: 1, timeoutSeconds: 30, retryBaseSeconds: 1, retryMaxSeconds: 1, availableAt: new Date(Date.now() - 1000),
  });
  const intervening = await tick();
  assert.ok(intervening);
  assert.equal(intervening.id, unrelated.id);
  await executeClaimedJobRun({ run: intervening, getHandler: () => ({ ...handler, parsePayload: () => ({}), execute: async () => {} }) });

  const crashed = await tick();
  assert.ok(crashed?.lockToken);
  const child = fork("tests/fixtures/kinopoisk/contending-worker.ts", [JSON.stringify({
    payload: handler.parsePayload(crashed.payload), runId: crashed.id, lockToken: crashed.lockToken,
    source: "event", jobId: null, attempt: crashed.attempts,
  }), "crash"], { execArgv: ["--import", "tsx"], stdio: ["ignore", "ignore", "inherit", "ipc"] });
  try {
    const [message] = await Promise.race([
      once(child, "message", { signal: AbortSignal.timeout(10_000) }),
      once(child, "exit").then(() => assert.fail("Worker exited before processing the slice")),
    ]);
    assert.equal(message, "started");
  } finally {
    child.kill("SIGKILL");
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit");
  }
  await client`update job_runs set lock_expires_at=now()-interval '1 second' where id=${crashed.id}`;
  await jobs.recoverExpiredJobRuns();
  await client`update job_runs set available_at=now() where id=${crashed.id}`;
  const resumed = await tick();
  assert.ok(resumed?.lockToken);
  assert.notEqual(resumed.lockToken, crashed.lockToken);
  await work(resumed);
  assert.equal(pages[5], 6);
  assert.equal((await queries.getCollectionImport(owner, started.id))?.downloaded, 2000);

  const thirdDownload = await tick();
  assert.ok(thirdDownload);
  await work(thirdDownload);
  const { ProviderRequestDeferredError } = await import("../src/lib/covers/provider-request-budget");
  const originalMatch = dependencies.match;
  const checkpoint = {
    byId: { "film:12345": null }, byImdb: { tt1234567: [] },
    byTitle: { '["film","Проверка",2024]': { candidates: [], incomplete: false } },
  };
  dependencies.match = async (...args) => {
    const matched = await originalMatch(...args);
    return {
      ...matched,
      checkpoints: [checkpoint],
      deferred: new Map([[0, new ProviderRequestDeferredError("provider-rate-limit", 600)]]),
    };
  };
  const waitingRun = await tick();
  assert.ok(waitingRun);
  await work(waitingRun);
  const waitingTask = await queries.getCollectionImport(owner, started.id);
  const waitingJob = await jobs.getJobRunById(waitingRun.id);
  assert.equal(waitingTask?.status, "queued");
  assert.equal(waitingTask?.waitReason, "provider-rate-limit");
  assert.equal(waitingTask?.nextAttemptAt, waitingJob?.availableAt.toISOString());
  assert.equal(waitingTask?.processed, 9);
  assert.equal(waitingTask?.errors, 0);
  assert.equal(waitingJob?.attempts, waitingRun.attempts - 1);
  assert.equal(await tick(), null);

  dependencies.match = async (...args) => {
    assert.deepEqual(args[3]?.[0], checkpoint);
    assert.deepEqual(args[3]?.slice(1), Array(9).fill(null));
    dependencies.match = originalMatch;
    return originalMatch(...args);
  };
  await client`update job_runs set available_at=now() where id=${waitingRun.id}`;

  const startedAt = performance.now();
  for (let i = 0; i < 300; i++) {
    const run = await tick();
    assert.ok(run);
    await work(run);
  }
  const done = await queries.getCollectionImport(owner, started.id);
  assert.equal(done?.status, "succeeded");
  assert.equal(done?.processed, 3000);
  assert.equal(done?.waitReason, null);
  const [cleanedCheckpoint] = await client`select tmdb_checkpoint from collection_import_entries where import_id=${started.id} and position=1`;
  assert.equal(cleanedCheckpoint.tmdb_checkpoint, null);
  assert.equal(pages.length, 15);
  t.diagnostic(`3000 rows, ${pages.length} simulated Kinopoisk responses, 0 real TMDB requests, ${Math.round(performance.now() - startedAt)}ms after download resumed`);
  const result = await queries.getCollectionImportResults(owner, started.id, 0, "new_by_id");
  assert.ok(result.kind === "ok");
  assert.equal(result.results.length, 50);
  assert.equal(result.hasMore, true);
  assert.doesNotMatch(JSON.stringify(result), /private-fixture/);
  const [saved] = await client`select preview from collection_import_entries where import_id=${started.id} and position=1`;
  assert.doesNotMatch(JSON.stringify(saved), /private-fixture/);
  assert.equal((await queries.getCollectionImportResults(other, started.id, 0)).kind, "not_found");
  const apiPreview = await invoke(`${root}/${started.id}/results?category=new_by_id`, (req) => previewApi.GET(req, context), ownerToken);
  assert.equal(apiPreview.status, 200);
  const body = await apiPreview.json();
  assert.equal(body.results.length, 50);
  assert.doesNotMatch(JSON.stringify(body), /private-fixture|lockToken|payload/);

  const plans = await client.begin(async (tx) => {
    await tx`analyze collection_imports`;
    await tx`analyze collection_import_entries`;
    const list = await tx`explain (analyze, buffers)
      select i.id, j.status from collection_imports i join job_runs j on j.id=i.run_id
      where i.author_id=${owner} and (j.finished_at is null or j.finished_at > now() - interval '7 days')
      order by i.created_at desc, i.id desc limit 51`;
    const preview = await tx`explain (analyze, buffers)
      select position, entry, preview from collection_import_entries
      where import_id=${started.id} and category='new_by_id' order by position limit 51 offset 50`;
    const unfinished = await tx`explain (analyze, buffers)
      select position, entry, tmdb_checkpoint from collection_import_entries
      where import_id=${started.id} and category is null order by position limit 10`;
    return [...list, ...preview, ...unfinished].map((line) => String(line["QUERY PLAN"]));
  });
  t.diagnostic(plans.filter((line) => /Execution Time|Scan/.test(line)).map((line) => line.trim()).join("; "));

  const expiredAt = new Date(done!.finishedAt!.getTime() + COLLECTION_RETENTION_MS + 1);
  assert.equal(await queries.getCollectionImport(owner, started.id, expiredAt), null);
  await db.transaction((tx) => queries.cleanupCollectionImports(tx, expiredAt));
  assert.equal((await client`select id from collection_imports where id=${started.id}`).length, 0);

  await queries.setCollectionImportEnabled(admin.id, true);
  fixtureTotal = 1300;
  duplicateAt = 1001;
  const broken = await start();
  assert.ok(broken.kind === "ok");
  for (let i = 0; i < 2; i++) {
    const run = await tick(); assert.ok(run); await work(run);
  }
  assert.equal((await queries.getCollectionImport(owner, broken.id))?.errorCode, "incomplete_collection");
  assert.equal((await queries.getCollectionImportResults(owner, broken.id, 0)).kind, "not_ready");
  await client`delete from collection_import_attempts where author_id=${owner}`;
  await queries.updateCollectionImportSettings(admin.id, { enabled: true, maxConcurrentImports: 1 });
  const retry = await queries.startCollectionImport(owner, { retryId: broken.id });
  assert.ok(retry.kind === "ok");
  assert.notEqual(retry.id, broken.id);
  const contending = await queries.startCollectionImport(other, { profileId: "2209771" });
  assert.ok(contending.kind === "ok");

  const active = await tick();
  assert.ok(active?.lockToken);
  let entered!: () => void;
  let release!: () => void;
  const inFlight = new Promise<void>((resolve) => { entered = resolve; });
  const hold = new Promise<void>((resolve) => { release = resolve; });
  const cancelled = new AbortController();
  const running = executeImportSlice({
    payload: handler.parsePayload(active.payload), runId: active.id, lockToken: active.lockToken,
    signal: cancelled.signal, source: "event", jobId: null, attempt: active.attempts,
  }, { ...dependencies, async download() { entered(); await hold; cancelled.signal.throwIfAborted(); throw new Error("test"); } });
  void running.catch(() => undefined);
  try {
    await inFlight;
    const second = await tick();
    assert.ok(second?.lockToken);
    await promisify(execFile)(process.execPath, ["--import", "tsx", "tests/fixtures/kinopoisk/contending-worker.ts", JSON.stringify({
      payload: handler.parsePayload(second.payload), runId: second.id, lockToken: second.lockToken,
      source: "event", jobId: null, attempt: second.attempts,
    })]);
    assert.equal(await queries.cancelCollectionImport(owner, retry.id), "ok");
    cancelled.abort();
    assert.equal(await queries.cancelCollectionImport(other, contending.id), "ok");
  } finally {
    release();
  }
  await assert.rejects(running, { name: "AbortError" });
  const after = await queries.getCollectionImport(owner, retry.id);
  assert.equal(after?.status, "cancelled");
  assert.equal(after?.downloaded, 0);

  const stale = await start();
  assert.ok(stale.kind === "ok");
  const staleRun = await tick();
  assert.ok(staleRun?.lockToken);
  assert.equal(await queries.cancelCollectionImport(owner, stale.id), "ok");
  duplicateAt = undefined;
  await assert.rejects(executeImportSlice({
    payload: handler.parsePayload(staleRun.payload), runId: staleRun.id, lockToken: staleRun.lockToken,
    signal: new AbortController().signal, source: "event", jobId: null, attempt: staleRun.attempts,
  }, dependencies), { code: "lease-lost" });
  assert.equal((await queries.getCollectionImport(owner, stale.id))?.downloaded, 0);
  for (const url of ["https://www.kinopoisk.ru/user/19439673/", "https://www.kinopoisk.ru/user/import-limits-test/"]) {
    const response = await invoke(root, api.POST, ownerToken, { ...request, body: JSON.stringify({ url }) });
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get("retry-after")) > 0);
    const body = await response.json();
    assert.equal(body.error, "rate_limited");
    assert.ok(Date.parse(body.retryAt) > Date.now());
  }
});
