import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import test from "node:test";

const testUrl = process.env.COLLECTION_IMPORT_TEST_DATABASE_URL;

test("confirmation applies ratings once and submits new records with metadata in the same commit", { skip: !testUrl, timeout: 60000 }, async (t) => {
  process.env.DATABASE_URL = testUrl!;
  const { db, getDbClient } = await import("../src/db");
  const { collectionImports } = await import("../src/db/schema");
  const { eq } = await import("drizzle-orm");
  const queries = await import("../src/db/queries/collection-imports");
  const jobs = await import("../src/db/queries/jobs");
  const { applyImportSlice } = await import("../src/lib/collection-import/apply");
  const { describeTmdbFilmSource, normalizeTmdbFilmSnapshot } = await import("../src/lib/providers/tmdb-film-adapter");
  const { saveProviderSnapshot } = await import("../src/db/queries/provider-snapshots");
  const { snapshotHash } = await import("../src/lib/providers/snapshot-values");
  const client = getDbClient();

  const tmdbId = String(700000000 + Math.floor(Math.random() * 100000000));
  const marker = `apply-fixture-${crypto.randomUUID()}`;
  const [author] = await client<{ id: number }[]>`insert into authors(code,name,access_profile_id)
    values(${marker},${marker},(select id from author_access_profiles order by id limit 1)) returning id`;
  const [profile] = await client<{ id: number; can_publish_media_without_review: boolean }[]>`select p.id,p.can_publish_media_without_review
    from author_access_profiles p join authors a on a.access_profile_id=p.id where a.id=${author.id}`;
  const [settings] = await client<{ media_auto_moderation_mode: string }[]>`select media_auto_moderation_mode from archive_settings where id=1`;
  t.after(async () => {
    await client`update author_access_profiles set can_publish_media_without_review=${profile.can_publish_media_without_review} where id=${profile.id}`;
    if (settings) await client`update archive_settings set media_auto_moderation_mode=${settings.media_auto_moderation_mode} where id=1`;
    else await client`delete from archive_settings where id=1`;
    await client.end();
  });
  await client`update author_access_profiles set can_publish_media_without_review=false where id=${profile.id}`;
  await client`insert into archive_settings(id,media_auto_moderation_mode) values(1,'enforce') on conflict(id) do update set media_auto_moderation_mode='enforce'`;
  const [other] = await client<{ id: number }[]>`insert into authors(code,name,access_profile_id)
    values(${marker + "-other"},${marker},(select id from author_access_profiles order by id limit 1)) returning id`;
  const [existing] = await client<{ id: number }[]>`insert into media_items(code,title,media_type,release_year,publication_status)
    values(${marker},${marker},'film',2020,'published') returning id`;
  await client`insert into ratings(media_item_id,author_id,score) values(${existing.id},${author.id},90)`;
  await client`update collection_import_settings set enabled=true where id=1`;

  const makePreview = async (rows: { externalId: string; mediaItemId?: number; title: string; value: number }[]) => {
    await client`delete from collection_import_attempts where author_id=${author.id}`;
    const started = await queries.startCollectionImport(author.id, { profileId: "19439673" });
    assert.ok(started.kind === "ok");
    await client`update job_runs set status='succeeded', finished_at=now() where id=(select run_id from collection_imports where id=${started.id})`;
    await client`update collection_imports set stage='ready',total=${rows.length},downloaded=${rows.length},processed=${rows.length} where id=${started.id}`;
    for (const [index, row] of rows.entries()) {
      const candidate = { mediaType: "film", externalId: row.externalId, mediaItemId: row.mediaItemId, title: row.title, originalTitle: null, releaseYear: 2020 };
      const entry = { title: row.title, externalId: String(index + 1), releaseYear: 2020, rating: { value: row.value, min: 1, max: 10 } };
      const preview = { category: row.mediaItemId ? "existing_by_id" : "new_by_id", preselected: true, candidates: [candidate] };
      await client`insert into collection_import_entries(import_id,position,external_id,entry,preview,category)
        values(${started.id},${index + 1},${entry.externalId},${JSON.stringify(entry)},${JSON.stringify(preview)},${preview.category})`;
    }
    return started.id;
  };
  const id = await makePreview([
    { externalId: "700000001", mediaItemId: existing.id, title: marker, value: 3 },
    { externalId: tmdbId, title: marker + "-new", value: 8 },
    { externalId: "700000001", mediaItemId: existing.id, title: marker, value: 3 },
    { externalId: "700000003", mediaItemId: 2147483640, title: marker + "-gone", value: 7 },
  ]);
  assert.equal((await queries.confirmCollectionImport(other.id, id, { choices: {}, transferRatings: true, overwriteRatings: false })).kind, "not_found");
  const confirmed = await queries.confirmCollectionImport(author.id, id, { choices: {}, transferRatings: true, overwriteRatings: false });
  assert.equal(confirmed.kind, "ok");
  assert.equal((await queries.confirmCollectionImport(author.id, id, { choices: {}, transferRatings: true, overwriteRatings: true })).kind, "ok");

  const [claimed] = await client<{ id: number; lock_token: string }[]>`update job_runs set status='running',lock_token=gen_random_uuid()::text,
    lock_expires_at=now()+interval '5 minutes',attempts=1 where id=(select run_id from collection_imports where id=${id})
    returning id,lock_token`;
  const guard = { runId: claimed.id, lockToken: claimed.lock_token };
  const [task] = await db.select().from(collectionImports).where(eq(collectionImports.id, id));
  const prepare: NonNullable<Parameters<typeof applyImportSlice>[3]> = async (candidate) => {
    const descriptor = describeTmdbFilmSource(candidate.externalId!);
    const payload = { id: Number(candidate.externalId), title: candidate.title, original_title: candidate.title, release_date: "2020-01-01",
      overview: "Fixture description", credits: { cast: [], crew: [] }, genres: [], production_companies: [], production_countries: [],
      runtime: 90, original_language: "en" };
    const snapshot = await saveProviderSnapshot({ ...descriptor, payload, payloadHash: snapshotHash(payload), contentType: "application/json",
      requestStartedAt: new Date(), fetchedAt: new Date() });
    const projection = normalizeTmdbFilmSnapshot(snapshot);
    return { cover: { ok: true, coverUrl: "authors/fixture/poster.jpg", coverThumbUrl: "authors/fixture/poster.webp",
      thumbnailError: null, source: { provider: "tmdb", externalId: `movie:${candidate.externalId}:/fixture.jpg`, pageUrl: projection.sourceUrl } },
      fields: projection.fields, metadata: { provider: "tmdb", externalId: candidate.externalId!, sourceUrl: projection.sourceUrl,
      facts: projection.facts, snapshotReferences: [{ id: snapshot.id, payloadHash: snapshot.payloadHash }] } };
  };
  assert.equal(await applyImportSlice(task, guard, new AbortController().signal, prepare), false);
  await jobs.finishJobRun({ id: guard.runId, lockToken: guard.lockToken, status: "failed", errorCode: "fixture-interrupted", errorMessage: "Fixture interruption" });
  await client`delete from collection_import_attempts where author_id=${author.id}`;
  const retry = await queries.startCollectionImport(author.id, { retryId: id });
  assert.equal(retry.kind, "ok");
  assert.ok("id" in retry && retry.id === id);
  const [resumedRun] = await client<{ id: number; lock_token: string }[]>`update job_runs set status='running',lock_token=gen_random_uuid()::text,
    lock_expires_at=now()+interval '5 minutes',attempts=1 where id=(select run_id from collection_imports where id=${id})
    returning id,lock_token`;
  const resumedGuard = { runId: resumedRun.id, lockToken: resumedRun.lock_token };
  const [resumedTask] = await db.select().from(collectionImports).where(eq(collectionImports.id, id));
  assert.equal(resumedTask.applyProcessed, 3);
  assert.equal(await applyImportSlice(resumedTask, resumedGuard, new AbortController().signal, prepare), true);
  const [score] = await client`select score from ratings where media_item_id=${existing.id} and author_id=${author.id}`;
  assert.equal(score.score, 90);
  const [created] = await client`select m.id,m.code,m.publication_status,m.cover_url,m.cover_thumb_url,m.cover_source_provider,m.cover_source_external_id,md.source_external_id,r.score from media_items m
    join media_item_metadata md on md.media_item_id=m.id
    join ratings r on r.media_item_id=m.id and r.author_id=${author.id}
    where m.created_by_author_id=${author.id} and md.source_external_id=${tmdbId}`;
  assert.ok(created);
  assert.match(created.code, /^film-[a-z0-9-]+-[a-f0-9]{8}$/);
  assert.ok(!created.code.startsWith("import-"));
  assert.equal(created.publication_status, "submitted");
  assert.equal(created.score, 80);
  assert.equal(created.cover_url, "authors/fixture/poster.jpg");
  assert.equal(created.cover_thumb_url, "authors/fixture/poster.webp");
  assert.equal(created.cover_source_provider, "tmdb");
  assert.equal(created.cover_source_external_id, `movie:${tmdbId}:/fixture.jpg`);
  const [summary] = await db.select().from(collectionImports).where(eq(collectionImports.id, id));
  assert.equal(summary.stage, "applied");
  assert.equal(summary.applied, 1);
  assert.equal(summary.skipped, 2);
  assert.equal(summary.applyErrors, 1);
  const [submission] = await client<{ id: string }[]>`select id from domain_events where type='media.submitted' and aggregate_id=${String(created.id)}`;
  assert.ok(submission);
  assert.equal((await client`select id from media_item_title_aliases where media_item_id=${created.id}`).length, 0);
  const { getDomainEvent } = await import("../src/lib/domain-events/persistence");
  const { mediaAutomoderationConsumer } = await import("../src/lib/automoderation/consumer");
  await db.transaction(async tx => {
    const event = await getDomainEvent(tx, submission.id);
    assert.ok(event);
    await mediaAutomoderationConsumer.handle(tx, event as Parameters<typeof mediaAutomoderationConsumer.handle>[1]);
  });
  const [check] = await client<{ id: number }[]>`select id from automoderation_checks where source_event_id=${submission.id}`;
  assert.ok(check);
  assert.equal((await client`select id from job_runs where type='moderation.auto-check' and payload->>'checkId'=${String(check.id)}`).length, 1);
  await client`update automoderation_checks set status='running' where id=${check.id}`;
  const { mediaItems } = await import("../src/db/schema");
  const [submitted] = await db.select().from(mediaItems).where(eq(mediaItems.id, Number(created.id)));
  const { autoApproveMediaItem } = await import("../src/lib/automoderation/media-policy");
  assert.ok(await autoApproveMediaItem({ checkId: check.id, mediaItemId: submitted.id,
    expectedRevision: submitted.moderationRevision, expectedUpdatedAt: submitted.updatedAt }));
  assert.equal((await client`select publication_status from media_items where id=${created.id}`)[0].publication_status, "published");

  await jobs.finishJobRun({ id: resumedGuard.runId, lockToken: resumedGuard.lockToken, status: "succeeded" });
  await assert.rejects(applyImportSlice(task, guard, new AbortController().signal, prepare), { code: "lease-lost" });
  assert.equal((await client`select id from media_items where created_by_author_id=${author.id}`).length, 1);

  const overwrite = await makePreview([{ externalId: "700000001", mediaItemId: existing.id, title: marker, value: 4 }]);
  await queries.confirmCollectionImport(author.id, overwrite, { choices: {}, transferRatings: true, overwriteRatings: true });
  const [run] = await client<{ id: number; lock_token: string }[]>`update job_runs set status='running',lock_token=gen_random_uuid()::text,
    lock_expires_at=now()+interval '5 minutes' where id=(select run_id from collection_imports where id=${overwrite}) returning id,lock_token`;
  const [overwriteTask] = await db.select().from(collectionImports).where(eq(collectionImports.id, overwrite));
  await applyImportSlice(overwriteTask, { runId: run.id, lockToken: run.lock_token }, new AbortController().signal, prepare);
  assert.equal((await client`select score from ratings where media_item_id=${existing.id} and author_id=${author.id}`)[0].score, 40);
  await jobs.finishJobRun({ id: run.id, lockToken: run.lock_token, status: "succeeded" });

  await client`update author_access_profiles set can_publish_media_without_review=true where id=${profile.id}`;
  const trustedId = await makePreview([{ externalId: String(Number(tmdbId) + 1), title: marker + "-trusted", value: 7 }]);
  await queries.confirmCollectionImport(author.id, trustedId, { choices: {}, transferRatings: true, overwriteRatings: false });
  const [trustedRun] = await client<{ id: number; lock_token: string }[]>`update job_runs set status='running',lock_token=gen_random_uuid()::text,
    lock_expires_at=now()+interval '5 minutes' where id=(select run_id from collection_imports where id=${trustedId}) returning id,lock_token`;
  const [trustedTask] = await db.select().from(collectionImports).where(eq(collectionImports.id, trustedId));
  await applyImportSlice(trustedTask, { runId: trustedRun.id, lockToken: trustedRun.lock_token }, new AbortController().signal, prepare);
  const [trusted] = await client`select m.id,m.code,m.publication_status from media_items m join media_item_metadata md on md.media_item_id=m.id where m.created_by_author_id=${author.id} and md.source_external_id=${String(Number(tmdbId) + 1)}`;
  assert.ok(trusted);
  assert.match(trusted.code, /^film-[a-z0-9-]+-[a-f0-9]{8}$/);
  assert.equal(trusted.publication_status, "published");
  assert.equal((await client`select id from domain_events where type='media.submitted' and aggregate_id=${String(trusted.id)}`).length, 0);
  assert.equal((await client`select id from domain_events where type='media.published' and aggregate_id=${String(trusted.id)}`).length, 1);
  await jobs.finishJobRun({ id: trustedRun.id, lockToken: trustedRun.lock_token, status: "succeeded" });

  await client`update author_access_profiles set can_publish_media_without_review=false where id=${profile.id}`;
  const problemId = await makePreview([{ externalId: String(Number(tmdbId) + 2), title: marker + "-problem", value: 7 }]);
  await queries.confirmCollectionImport(author.id, problemId, { choices: {}, transferRatings: false, overwriteRatings: false });
  const [problemRun] = await client<{ id: number; lock_token: string }[]>`update job_runs set status='running',lock_token=gen_random_uuid()::text,
    lock_expires_at=now()+interval '5 minutes' where id=(select run_id from collection_imports where id=${problemId}) returning id,lock_token`;
  const [problemTask] = await db.select().from(collectionImports).where(eq(collectionImports.id, problemId));
  await applyImportSlice(problemTask, { runId: problemRun.id, lockToken: problemRun.lock_token }, new AbortController().signal, prepare);
  const [problemItem] = await client<{ id: number }[]>`select m.id from media_items m join media_item_metadata md on md.media_item_id=m.id where m.created_by_author_id=${author.id} and md.source_external_id=${String(Number(tmdbId) + 2)}`;
  const [problemEvent] = await client<{ id: string }[]>`select id from domain_events where type='media.submitted' and aggregate_id=${String(problemItem.id)}`;
  await db.transaction(async tx => {
    const event = await getDomainEvent(tx, problemEvent.id);
    assert.ok(event);
    await mediaAutomoderationConsumer.handle(tx, event as Parameters<typeof mediaAutomoderationConsumer.handle>[1]);
  });
  const [problemCheck] = await client<{ id: number }[]>`select id from automoderation_checks where source_event_id=${problemEvent.id}`;
  // Missing provider evidence is a real automoderation failure and keeps the submission for review.
  await client`delete from media_item_provider_snapshots where media_item_id=${problemItem.id}`;
  const { processAutomoderationCheck } = await import("../src/lib/automoderation/process");
  await processAutomoderationCheck(problemCheck.id);
  const [review] = await client`select decision,reason_codes from automoderation_checks where id=${problemCheck.id}`;
  assert.equal(review.decision, "NEEDS_REVIEW");
  assert.ok(review.reason_codes.includes("provider_snapshot_missing"));
  assert.equal((await client`select publication_status from media_items where id=${problemItem.id}`)[0].publication_status, "submitted");
  await jobs.finishJobRun({ id: problemRun.id, lockToken: problemRun.lock_token, status: "succeeded" });
});
