import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
const url = process.env.MUSICBRAINZ_ALBUM_IMPORT_TEST_DATABASE_URL;
test("cleanup fences checkpoints, protects reviews/ratings and preserves shared RAW/release links", { skip: !url }, async () => {
  process.env.DATABASE_URL = url!;
  const sql = postgres(url!, { max: 1, onnotice() {} });
  const { getDbClient } = await import("../src/db");
  const { cleanupMusicBrainzDiscography } = await import("../src/db/queries/musicbrainz-discography-cleanup");
  let itemId: number | undefined, runId: number | undefined;
  const snapshots: number[] = [];
  try {
    const [item] = await sql`INSERT INTO media_items(code,title,media_type) VALUES(${randomUUID()},'Cleanup fixture','music') RETURNING id`;
    itemId = item.id;
    const release = randomUUID();
    const parts: number[] = [];
    for (let i = 0; i < 4; i++) {
      const mbid = randomUUID();
      const [part] = await sql`INSERT INTO title_parts(media_item_id,type,number,sort_order,name,source_provider,external_id,facts) VALUES(${item.id},'album',${i+1},${i+1},'Part','musicbrainz',${mbid},${sql.json({ releaseMbid: release })}) RETURNING id`;
      parts.push(part.id);
      if (i === 3) continue;
      const raw = { id: mbid, primary_type: "Album", secondary_types: i === 1 ? [] : ["Live"], has_official_release: true };
      const [snapshot] = await sql`INSERT INTO provider_snapshots(provider_code,resource_type,external_id,api_method,request_params,request_key,payload,content_type,payload_hash,request_started_at,fetched_at) VALUES('musicbrainz','release-group',${mbid},'sql.release-group.details','{}',${randomUUID()},${sql.json(raw)},'application/json','hash',now(),now()) RETURNING id`;
      snapshots.push(snapshot.id);
      await sql`INSERT INTO provider_part_snapshot_links(media_item_id,snapshot_id,part_id) VALUES(${item.id},${snapshot.id},${part.id})`;
    }
    const [http] = await sql`INSERT INTO provider_snapshots(provider_code,resource_type,external_id,api_method,request_params,request_key,payload,content_type,payload_hash,request_started_at,fetched_at) VALUES('musicbrainz','release',${release},'http.release.lookup','{}',${randomUUID()},'{}','application/json','hash',now(),now()) RETURNING id`;
    snapshots.push(http.id);
    await sql`INSERT INTO provider_part_snapshot_links(media_item_id,snapshot_id) VALUES(${item.id},${http.id})`;
    // Existing author fixture is optional: protected references are covered when one exists.
    const [author] = await sql`SELECT id FROM authors LIMIT 1`;
    if (author) await sql`INSERT INTO ratings(media_item_id,author_id,part_id,score) VALUES(${item.id},${author.id},${parts[2]},80)`;
    const initial = { batchSize: 1, checkpoint: { afterId: parts[0] - 1, throughId: parts[3], processed: 0, removed: 0, skippedUnknown: 0, skippedProtected: 0 } };
    const [run] = await sql`INSERT INTO job_runs(type,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds,lock_token,lock_expires_at) VALUES('media.musicbrainz-discography-cleanup',${sql.json(initial)},'manual','running',now(),now(),3,300,1,10,'lease',now()+interval '5 minutes') RETURNING id`;
    runId = run.id;
    let payload = initial;
    for (let i = 0; i < 4; i++) {
      const result = await cleanupMusicBrainzDiscography(payload, { runId: run.id, lockToken: "lease" }, new AbortController().signal);
      payload = (await sql`SELECT payload FROM job_runs WHERE id=${run.id}`)[0].payload as typeof initial;
      if (result.complete) break;
    }
    assert.equal(payload.checkpoint.processed, 4);
    assert.equal(payload.checkpoint.removed, author ? 1 : 2);
    assert.equal(payload.checkpoint.skippedProtected, author ? 1 : 0);
    assert.equal(payload.checkpoint.skippedUnknown, 1);
    assert.equal((await sql`SELECT id FROM provider_snapshots WHERE id IN ${sql(snapshots)}`).length, snapshots.length);
    assert.equal((await sql`SELECT * FROM provider_part_snapshot_links WHERE media_item_id=${item.id} AND snapshot_id=${http.id}`).length, 1);
    await sql`UPDATE job_runs SET lock_token='other' WHERE id=${run.id}`;
    await assert.rejects(cleanupMusicBrainzDiscography(payload, { runId: run.id, lockToken: "lease" }, new AbortController().signal), /STALE_SNAPSHOT_JOB/);
  } finally {
    if (itemId) { await sql`DELETE FROM ratings WHERE media_item_id=${itemId}`; await sql`DELETE FROM provider_part_snapshot_links WHERE media_item_id=${itemId}`; await sql`DELETE FROM title_parts WHERE media_item_id=${itemId}`; await sql`DELETE FROM media_items WHERE id=${itemId}`; }
    if (runId) await sql`DELETE FROM job_runs WHERE id=${runId}`;
    if (snapshots.length) await sql`DELETE FROM provider_snapshots WHERE id IN ${sql(snapshots)}`;
    await sql.end(); await getDbClient().end();
  }
});
