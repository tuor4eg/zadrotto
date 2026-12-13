import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createMetadataBackfillCheckpoint } from "../src/lib/media/metadata-backfill-progress";

const testUrl = process.env.METADATA_BACKFILL_TEST_DATABASE_URL;
test("checkpoint updates preserve payload, reject stale owners and bound resume reads by IDs", { skip: !testUrl, timeout: 20000 }, async () => {
  const schema = `backfill_checkpoint_${process.pid}_${Date.now()}`;
  const url = new URL(testUrl!);
  url.searchParams.set("options", `-c search_path=${schema}`);
  process.env.DATABASE_URL = url.toString();
  const { getDbClient } = await import("../src/db");
  const client = getDbClient();
  const { saveMetadataBackfillCheckpoint } = await import("../src/db/queries/metadata-backfill-progress");
  const { getMetadataBackfillItemsByIds } = await import("../src/db/queries/media-item-metadata");
  const checkpoint = createMetadataBackfillCheckpoint([]);
  try {
    await client.unsafe(`create schema ${schema};
      create table job_runs(id integer primary key,status text,lock_token text,lock_expires_at timestamptz,payload jsonb,updated_at timestamptz);
      insert into job_runs values(1,'running','owner',now()+interval '5 minutes','{"force":true,"mediaType":"film","afterId":9}',now());
      create table media_carriers(id integer primary key,code text);
      create table media_items(id integer primary key,title text,original_title text,release_year integer,media_type text,media_carrier_id integer,metadata_attempted_at timestamptz,metadata_search_disabled boolean,publication_status text);
      create table media_item_metadata(media_item_id integer primary key,source_external_id text,source_provider text);
      insert into media_items values(1,'A',null,2000,'film',null,null,false,'published'),(2,'B',null,2001,'film',null,null,true,'published'),(3,'C',null,2002,'series',null,null,false,'draft');`);
    await saveMetadataBackfillCheckpoint({ runId: 1, lockToken: "owner" }, checkpoint);
    const [saved] = await client`select payload from job_runs where id=1`;
    assert.equal(saved.payload.force, true);
    assert.equal(saved.payload.afterId, 9);
    assert.deepEqual(saved.payload.backfillCheckpoint, checkpoint);
    await assert.rejects(saveMetadataBackfillCheckpoint({ runId: 1, lockToken: "old-owner" }, checkpoint), /STALE_SNAPSHOT_JOB/);
    await client`update job_runs set lock_expires_at=now()-interval '1 second' where id=1`;
    await assert.rejects(saveMetadataBackfillCheckpoint({ runId: 1, lockToken: "owner" }, checkpoint), /STALE_SNAPSHOT_JOB/);
    assert.deepEqual((await getMetadataBackfillItemsByIds([1, 2, 3], {})).map(item => item.id), [1]);
    assert.equal((await getMetadataBackfillItemsByIds([1, 3], { mediaItemId: 3, partsOnly: true }))[0]?.id, 3);
    assert.deepEqual(await getMetadataBackfillItemsByIds([1, 3], { mediaType: "series" }), []);
    assert.deepEqual(await getMetadataBackfillItemsByIds([], {}), []);
  } finally {
    await client.unsafe(`drop schema if exists ${schema} cascade`);
    await client.end();
  }
});
