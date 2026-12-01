import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
import type { MusicBrainzTrack } from "../src/lib/providers/musicbrainz-adapter";

// Disposable, fully migrated application DB only. Never falls back to DATABASE_URL.
const databaseUrl = process.env.MUSICBRAINZ_TRACKLIST_TEST_DATABASE_URL;

test("tracklist collection is fair, validates current sources and atomically shares RAW without overwriting editorial data", { skip: !databaseUrl }, async t => {
  const previousUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = databaseUrl!;
  const sql = postgres(databaseUrl!, { max: 4, onnotice() {} });
  const appDb = await import("../src/db");
  const { claimMusicBrainzTracklist: claim, applyMusicBrainzTracklist: apply, getSharedMusicBrainzTracklistError: sharedError } = await import("../src/db/queries/musicbrainz-tracklists");
  const { describeMusicBrainzReleaseSource } = await import("../src/lib/providers/musicbrainz-adapter");
  const { saveProviderSnapshot } = await import("../src/db/queries/provider-snapshots");
  const { snapshotHash } = await import("../src/lib/providers/snapshot-values");
  const fixture = `mb-tracks-${randomUUID()}`;
  const itemIds: number[] = [], runIds: number[] = [], snapshotIds: number[] = [];
  let authorId: number | undefined, profileId: number | undefined;
  const signal = () => new AbortController().signal;
  const checkpoint = { attempts: 1, processed: 1, cached: 0, failed: 0 };
  const tracks: MusicBrainzTrack[] = [{ disc: 1, position: 1, number: "A1", title: "First track", trackMbid: randomUUID(), recordingMbid: randomUUID(), durationMs: 120000, artistCredit: [] }];
  const newGuard = async () => {
    const lockToken = randomUUID();
    const [row] = await sql`INSERT INTO job_runs(type,queue,priority,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds,lock_token,lock_expires_at)
      VALUES('media.musicbrainz-tracklists','background',0,'{"limit":25}'::jsonb,'manual','running',now(),now(),3,60,1,10,${lockToken},now()+interval '5 minutes') RETURNING id`;
    runIds.push(row.id);
    return { runId: row.id as number, lockToken };
  };
  const newItem = async (options: { status?: "private" | "submitted" | "rejected" | "published"; disabled?: boolean; provider?: string; artistMbid?: string; metadataFacts?: Record<string, unknown> } = {}) => {
    const artistMbid = options.artistMbid ?? randomUUID();
    const [row] = await sql`INSERT INTO media_items(code,title,media_type,publication_status,metadata_search_disabled) VALUES(${`${fixture}-${itemIds.length}`},'Tracklist fixture','music',${options.status ?? "published"},${options.disabled ?? false}) RETURNING id`;
    itemIds.push(row.id);
    await sql`INSERT INTO media_item_metadata(media_item_id,source_provider,source_external_id,facts) VALUES(${row.id},${options.provider ?? "musicbrainz"},${artistMbid},${sql.json(options.metadataFacts ?? {})})`;
    return { id: row.id as number, artistMbid };
  };
  const newPart = async (mediaItemId: number, releaseMbid = randomUUID(), facts: Record<string, unknown> = {}) => {
    const [row] = await sql`INSERT INTO title_parts(media_item_id,type,number,sort_order,name,source_provider,external_id,facts)
      SELECT ${mediaItemId},'album',coalesce(max(number),0)+1,coalesce(max(sort_order),0)+1,'Editorial album','musicbrainz',${randomUUID()},${sql.json({ releaseMbid, manual: { keep: true }, ...facts })}
      FROM title_parts WHERE media_item_id=${mediaItemId} RETURNING id`;
    return { id: row.id as number, releaseMbid };
  };
  const snapshot = async (releaseMbid: string, values = tracks) => {
    const payload = { id: releaseMbid, title: "Release", media: values.length ? [{ position: 1, "track-count": values.length, tracks: values.map(track => ({
      id: track.trackMbid, position: track.position, number: track.number, title: track.title, length: track.durationMs,
      recording: { id: track.recordingMbid }, "artist-credit": [],
    })) }] : [] };
    const saved = await saveProviderSnapshot({ ...describeMusicBrainzReleaseSource(releaseMbid), payload, payloadHash: snapshotHash(payload), contentType: "application/json", requestStartedAt: new Date(), fetchedAt: new Date() });
    snapshotIds.push(saved.id);
    return { id: saved.id, payloadHash: saved.payloadHash };
  };
  const factsFor = async (id: number) => (await sql`SELECT facts FROM title_parts WHERE id=${id}`)[0]?.facts;
  const linksFor = (id: number) => sql`SELECT media_item_id,part_id,snapshot_id FROM provider_part_snapshot_links WHERE snapshot_id=${id} ORDER BY media_item_id`;
  try {
    await t.test("claim rotates between large and small artists and excludes ineligible or already completed parts", async () => {
      const big = await newItem();
      for (let i = 0; i < 30; i++) await newPart(big.id);
      const small = await newItem();
      const smallPart = await newPart(small.id, randomUUID(), { tracklistError: { attempts: 3, nextRetryAt: "2000-01-01T00:00:00.000Z" } });
      for (const options of [{ status: "private" as const }, { status: "submitted" as const }, { status: "rejected" as const }, { disabled: true }, { provider: "tmdb" }, { artistMbid: "not-an-mbid" }]) {
        await newPart((await newItem(options)).id);
      }
      await newPart((await newItem()).id, "invalid-release-id");
      await newPart((await newItem()).id, randomUUID(), { tracklist: [] });
      await newPart((await newItem()).id, randomUUID(), { tracklist: tracks });
      await newPart((await newItem()).id, randomUUID(), { tracklistError: { attempts: 8, nextRetryAt: "2999-01-01T00:00:00.000Z" } });
      const guard = await newGuard();
      assert.equal((await claim(guard, signal()))?.mediaItemId, big.id);
      assert.deepEqual(await claim(guard, signal()), { mediaItemId: small.id, artistMbid: small.artistMbid, partId: smallPart.id, releaseMbid: smallPart.releaseMbid, attempts: 3 });
      await sql`UPDATE title_parts SET facts=facts||'{"tracklist":[]}'::jsonb WHERE media_item_id IN ${sql([big.id, small.id])}`;
      assert.equal(await claim(guard, signal()), null);
      const changed = await newItem();
      const changedPart = await newPart(changed.id, randomUUID(), { tracklistError: { releaseMbid: randomUUID(), attempts: 8, nextRetryAt: "2999-01-01T00:00:00.000Z" } });
      assert.equal((await claim(guard, signal()))?.partId, changedPart.id, "an error for an old selected release cannot postpone the new one");
      await sql`UPDATE title_parts SET facts=facts||'{"tracklist":[]}'::jsonb WHERE id=${changedPart.id}`;
      const stale = { ...guard, lockToken: randomUUID() };
      await assert.rejects(claim(stale, signal()));
      const abort = new AbortController(); abort.abort();
      await assert.rejects(claim(guard, abort.signal));
    });

    await t.test("one RAW release populates separate parents and preserves manual fields, scores and reviews", async () => {
      const release = randomUUID(), first = await newItem(), second = await newItem();
      const a = await newPart(first.id, release, { tracklistError: { code: "old", attempts: 1 } });
      const sibling = await newPart(first.id, release, { siblingManual: "preserved" });
      const b = await newPart(second.id, release);
      const excluded: number[] = [];
      for (const options of [{ status: "private" as const }, { status: "submitted" as const }, { disabled: true }, { provider: "tmdb" }, { artistMbid: "not-an-mbid" }]) {
        excluded.push((await newPart((await newItem(options)).id, release)).id);
      }
      [profileId] = (await sql`INSERT INTO author_access_profiles(code,name) VALUES(${fixture},'Test') RETURNING id`).map(row => row.id);
      [authorId] = (await sql`INSERT INTO authors(code,name,access_profile_id) VALUES(${fixture},'Test',${profileId!}) RETURNING id`).map(row => row.id);
      await sql`UPDATE title_parts SET description='Manual description',number=7,sort_order=42,year=1980,episode_count=99,cover_url='/manual.jpg',poster_source_url='https://example.invalid/manual' WHERE id=${a.id}`;
      await sql`INSERT INTO ratings(media_item_id,part_id,author_id,score) VALUES(${first.id},${a.id},${authorId!},80)`;
      const [review] = await sql`INSERT INTO contributions(type,author_id,primary_media_item_id,part_id,status) VALUES('review',${authorId!},${first.id},${a.id},'published') RETURNING id`;
      await sql`INSERT INTO contribution_reviews(contribution_id,title,body) VALUES(${review.id},'Review','Manual review body')`;
      const [before] = await sql`SELECT * FROM title_parts WHERE id=${a.id}`;
      const ref = await snapshot(release), guard = await newGuard();
      assert.equal(await apply({ releaseMbid: release, ref, tracks, guard, signal: signal(), limit: 25, checkpoint }), 3);
      const [after] = await sql`SELECT * FROM title_parts WHERE id=${a.id}`;
      const { facts: beforeFacts, updated_at: beforeUpdated, ...manualBefore } = before;
      const { facts: afterFacts, updated_at: afterUpdated, ...manualAfter } = after;
      assert.ok(beforeUpdated && afterUpdated);
      assert.deepEqual(manualAfter, manualBefore);
      assert.deepEqual(afterFacts.manual, beforeFacts.manual);
      assert.equal(afterFacts.releaseMbid, release);
      assert.equal(afterFacts.tracklistError, undefined);
      assert.deepEqual(afterFacts.tracklist, tracks);
      assert.deepEqual((await factsFor(sibling.id)).tracklist, tracks);
      assert.deepEqual((await factsFor(b.id)).tracklist, tracks);
      for (const id of excluded) assert.equal((await factsFor(id)).tracklist, undefined, "fan-out must preserve the same source eligibility boundary as claim");
      assert.equal((await sql`SELECT score FROM ratings WHERE part_id=${a.id}`)[0].score, 80);
      assert.equal((await sql`SELECT body FROM contribution_reviews WHERE contribution_id=${review.id}`)[0].body, "Manual review body");
      const links = await linksFor(ref.id);
      assert.deepEqual(links.map(link => link.part_id), [null, b.id], "a RAW shared by sibling parts must be linked to their parent, never stolen by the last part");
      assert.ok(links.every(link => link.snapshot_id === ref.id));
      assert.deepEqual((await sql`SELECT payload FROM job_runs WHERE id=${guard.runId}`)[0].payload, { limit: 25, checkpoint });
      const readyFacts = [await factsFor(a.id), await factsFor(sibling.id)];
      const third = await newPart(first.id, release, { thirdManual: "preserved" });
      assert.equal(await apply({ releaseMbid: release, ref, tracks, guard, signal: signal(), limit: 25, checkpoint }), 1);
      assert.deepEqual([await factsFor(a.id), await factsFor(sibling.id)], readyFacts, "ready siblings retain all working facts during later fan-out");
      assert.deepEqual((await factsFor(third.id)).tracklist, tracks);
      assert.equal((await factsFor(third.id)).thirdManual, "preserved");
      const afterThirdLinks = await linksFor(ref.id);
      assert.equal(afterThirdLinks.length, 2);
      assert.equal(afterThirdLinks.find(link => link.media_item_id === first.id)?.part_id, null);
      assert.equal(afterThirdLinks.find(link => link.media_item_id === second.id)?.part_id, b.id);
      assert.equal(await apply({ releaseMbid: release, ref, tracks: [], guard, signal: signal(), limit: 25, checkpoint }), 0);
      assert.deepEqual((await factsFor(a.id)).tracklist, tracks);
    });

    await t.test("error retry state remains separate from facts and successful empty tracks complete the part", async () => {
      const item = await newItem(), part = await newPart(item.id), guard = await newGuard();
      const error = { code: "rate-limit", at: new Date().toISOString(), attempts: 2, nextRetryAt: "2999-01-01T00:00:00.000Z" };
      assert.equal(await apply({ releaseMbid: part.releaseMbid, error, guard, signal: signal(), limit: 25, checkpoint: { ...checkpoint, failed: 1 } }), 1);
      assert.deepEqual((await factsFor(part.id)).tracklistError, { ...error, releaseMbid: part.releaseMbid });
      assert.equal((await factsFor(part.id)).tracklist, undefined);
      assert.equal(await claim(guard, signal()), null);
      const ref = await snapshot(part.releaseMbid, []);
      assert.equal(await apply({ releaseMbid: part.releaseMbid, ref, tracks: [], guard, signal: signal(), limit: 25, checkpoint }), 1);
      assert.deepEqual((await factsFor(part.id)).tracklist, []);
      assert.equal((await factsFor(part.id)).tracklistError, undefined);
      assert.equal(await claim(guard, signal()), null);
    });

    await t.test("new albums inherit shared release backoff and ignore errors for a former release", async () => {
      const release = randomUUID(), first = await newItem(), firstPart = await newPart(first.id, release), guard = await newGuard();
      const error = { code: "http-429", at: new Date().toISOString(), attempts: 4, nextRetryAt: "2999-01-01T00:00:00.000Z" };
      await apply({ releaseMbid: release, error, guard, signal: signal(), limit: 25, checkpoint });
      const second = await newItem(), secondPart = await newPart(second.id, release);
      assert.equal((await claim(guard, signal()))?.partId, secondPart.id);
      const inherited = await sharedError(release);
      assert.deepEqual(inherited, { ...error, releaseMbid: release });
      assert.equal(await apply({ releaseMbid: release, error: inherited!, guard, signal: signal(), limit: 25, checkpoint }), 1);
      assert.deepEqual((await factsFor(firstPart.id)).tracklistError, inherited);
      assert.deepEqual((await factsFor(secondPart.id)).tracklistError, inherited);
      assert.equal(await claim(guard, signal()), null);
      const changedRelease = randomUUID();
      await sql`UPDATE title_parts SET facts=facts||jsonb_build_object('releaseMbid',${changedRelease}::text) WHERE id=${secondPart.id}`;
      assert.equal(await sharedError(changedRelease), null, "a shared error is evidence only for the release that failed");
      assert.equal((await claim(guard, signal()))?.partId, secondPart.id);
      assert.deepEqual(await sharedError(release), inherited, "other albums retain the original release backoff");
      await sql`UPDATE title_parts SET facts=facts||'{"tracklist":[]}'::jsonb WHERE id=${secondPart.id}`;
    });

    await t.test("source changes, deletion, stale leases and wrong RAW prevent mutations", async () => {
      const guard = await newGuard();
      for (const change of ["release", "provider", "artist", "deleted", "lease", "expired", "raw"]) {
        const item = await newItem(), part = await newPart(item.id), ref = await snapshot(part.releaseMbid);
        if (change === "release") await sql`UPDATE title_parts SET facts=facts||jsonb_build_object('releaseMbid',${randomUUID()}::text) WHERE id=${part.id}`;
        if (change === "artist") await sql`UPDATE media_item_metadata SET source_external_id=${randomUUID()} WHERE media_item_id=${item.id}`;
        if (change === "provider") await sql`UPDATE media_item_metadata SET source_provider='tmdb' WHERE media_item_id=${item.id}`;
        if (change === "deleted") { await sql`DELETE FROM title_parts WHERE id=${part.id}`; await sql`DELETE FROM media_items WHERE id=${item.id}`; }
        const before = await factsFor(part.id);
        const selectedGuard = change === "lease" ? { ...guard, lockToken: randomUUID() } : change === "expired" ? await newGuard() : guard;
        if (change === "expired") await sql`UPDATE job_runs SET lock_expires_at=now()-interval '1 second' WHERE id=${selectedGuard.runId}`;
        const selectedRef = change === "raw" ? await snapshot(randomUUID()) : ref;
        const run = () => apply({ origin: { mediaItemId: item.id, artistMbid: item.artistMbid, partId: part.id, releaseMbid: part.releaseMbid, attempts: 0 }, releaseMbid: part.releaseMbid, ref: selectedRef, tracks, guard: selectedGuard, signal: signal(), limit: 25, checkpoint });
        if (["lease", "expired", "raw"].includes(change)) await assert.rejects(run());
        else assert.equal(await run(), 0);
        assert.deepEqual(await factsFor(part.id), before);
        assert.equal((await linksFor(ref.id)).length, 0);
        assert.deepEqual((await sql`SELECT payload FROM job_runs WHERE id=${selectedGuard.runId}`)[0].payload, { limit: 25 });
        if (change !== "deleted") await sql`UPDATE title_parts SET facts=facts||'{"tracklist":[]}'::jsonb WHERE id=${part.id}`;
      }
    });

    await t.test("cached shared RAW and saved errors cannot exceed the remaining album budget", async () => {
      const parent = await newItem(), release = randomUUID(), ref = await snapshot(release), guard = await newGuard();
      const parts = [];
      for (let i = 0; i < 5; i++) parts.push(await newPart(parent.id, release));
      const cp = { ...checkpoint, albumsProcessed: 1, startedAt: new Date().toISOString() };
      const budget = { maxAlbums: 3, maxRuntimeSeconds: 120, deadlineAt: Date.now() + 120000 };
      assert.equal(await apply({ releaseMbid: release, ref, guard, signal: signal(), limit: 25, checkpoint: cp, budget }), 2);
      assert.equal((await sql`select count(*)::int count from title_parts where media_item_id=${parent.id} and jsonb_typeof(facts->'tracklist')='array'`)[0].count, 2);
      const persisted = (await sql`select payload from job_runs where id=${guard.runId}`)[0].payload;
      assert.equal(persisted.checkpoint.albumsProcessed, 3);
      assert.equal(persisted.maxAlbums, 3);
      const error = { code: "http-503", attempts: 1, at: new Date().toISOString(), nextRetryAt: new Date(Date.now()+60000).toISOString() };
      const otherGuard = await newGuard();
      assert.equal(await apply({ releaseMbid: release, error, guard: otherGuard, signal: signal(), limit: 25, checkpoint: { ...checkpoint, albumsProcessed: 0 }, budget: { ...budget, maxAlbums: 2 } }), 2);
      assert.equal((await sql`select count(*)::int count from title_parts where media_item_id=${parent.id} and facts ? 'tracklistError'`)[0].count, 2);
      const expired = await newGuard();
      await assert.rejects(apply({ releaseMbid: release, ref, guard: expired, signal: signal(), limit: 25, checkpoint, budget: { ...budget, deadlineAt: Date.now()-1 } }));
      assert.equal((await factsFor(parts[4].id)).tracklist, undefined);
    });

    await t.test("RAW link, facts and checkpoint roll back together when the final checkpoint write fails", async () => {
      const release = randomUUID(), first = await newItem(), second = await newItem();
      const a = await newPart(first.id, release), b = await newPart(second.id, release), guard = await newGuard(), ref = await snapshot(release);
      const before = [await factsFor(a.id), await factsFor(b.id)];
      await sql.unsafe(`CREATE FUNCTION mb_tracklist_checkpoint_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id=${guard.runId} THEN RAISE EXCEPTION 'tracklist-checkpoint-failure'; END IF; RETURN NEW; END $$`);
      await sql.unsafe("CREATE TRIGGER mb_tracklist_checkpoint_fail BEFORE UPDATE ON job_runs FOR EACH ROW EXECUTE FUNCTION mb_tracklist_checkpoint_fail()");
      try {
        await assert.rejects(apply({ releaseMbid: release, ref, tracks, guard, signal: signal(), limit: 25, checkpoint }), error => error instanceof Error && error.cause instanceof Error && error.cause.message.includes("tracklist-checkpoint-failure"));
        assert.deepEqual([await factsFor(a.id), await factsFor(b.id)], before);
        assert.equal((await linksFor(ref.id)).length, 0);
        assert.deepEqual((await sql`SELECT payload FROM job_runs WHERE id=${guard.runId}`)[0].payload, { limit: 25 });
      } finally {
        await sql.unsafe("DROP TRIGGER mb_tracklist_checkpoint_fail ON job_runs");
        await sql.unsafe("DROP FUNCTION mb_tracklist_checkpoint_fail()");
      }
    });
  } finally {
    await sql.unsafe("DROP TRIGGER IF EXISTS mb_tracklist_checkpoint_fail ON job_runs");
    await sql.unsafe("DROP FUNCTION IF EXISTS mb_tracklist_checkpoint_fail()");
    if (itemIds.length) {
      await sql`DELETE FROM contributions WHERE primary_media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM ratings WHERE media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM provider_part_snapshot_links WHERE media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM title_parts WHERE media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM media_items WHERE id IN ${sql(itemIds)}`;
    }
    if (snapshotIds.length) await sql`DELETE FROM provider_snapshots WHERE id IN ${sql(snapshotIds)}`;
    if (runIds.length) await sql`DELETE FROM job_runs WHERE id IN ${sql(runIds)}`;
    if (authorId) await sql`DELETE FROM authors WHERE id=${authorId}`;
    if (profileId) await sql`DELETE FROM author_access_profiles WHERE id=${profileId}`;
    await sql.end();
    await appDb.getDbClient().end();
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  }
});
