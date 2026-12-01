import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";

const databaseUrl = process.env.MUSICBRAINZ_ARTIST_TEST_DATABASE_URL;

test("artist save queues one discography job without synchronously importing albums", { skip: !databaseUrl }, async () => {
  process.env.DATABASE_URL = databaseUrl!;
  const { db, getDbClient } = await import("../src/db");
  const { upsertMediaItemMetadata } = await import("../src/db/queries/media-item-metadata");
  const { snapshotHash } = await import("../src/lib/providers/snapshot-values");
  const { describeMusicBrainzSource } = await import("../src/lib/providers/musicbrainz-adapter");
  const artistId = randomUUID(), memberId = randomUUID(), genreId = randomUUID();
  const rollback = new Error("ROLLBACK_TEST_FIXTURE");
  try {
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(sql`insert into creator_roles(code,name) values('musician','Музыкант') on conflict do nothing`);
      const [item] = await tx.execute<{ id: number }>(sql`insert into media_items(code,title,media_type) values(${`mb-runtime-${artistId}`},'Manual name','music') returning id`);
      const raw = { id: artistId, name: "Band", artist_type: "Group", begin_date: "2001-01-01", aliases: [], links: [], genres: [{ id: genreId, name: `Genre ${genreId}` }], members: [
        { id: memberId, name: "Member", begin_date: "2001", end_date: "2005", attributes: ["guitar"] },
        { id: memberId, name: "Member", begin_date: "2010", end_date: null, attributes: ["vocals"] },
      ] };
      const descriptor = describeMusicBrainzSource(artistId);
      const hash = snapshotHash(raw);
      const [snapshot] = await tx.execute<{ id: number }>(sql`insert into provider_snapshots(provider_code,resource_type,external_id,api_method,request_params,request_key,payload,payload_hash,content_type,request_started_at,fetched_at)
        values('musicbrainz','artist',${artistId},${descriptor.apiMethod},${JSON.stringify(descriptor.requestParams)}::jsonb,${snapshotHash(descriptor.requestParams)},${JSON.stringify(raw)}::jsonb,${hash},'application/json',now(),now()) returning id`);
      const input = { mediaItemId: item.id, sourceProvider: "musicbrainz", sourceExternalId: artistId, facts: { forged: true }, snapshotReferences: [{ id: snapshot.id, payloadHash: hash }], requestProviderParts: true };
      await upsertMediaItemMetadata(input, tx);
      await upsertMediaItemMetadata(input, tx);
      const [metadata] = await tx.execute<{ facts: Record<string, unknown>; title: string }>(sql`select md.facts,m.title from media_item_metadata md join media_items m on m.id=md.media_item_id where m.id=${item.id}`);
      assert.equal(metadata.title, "Manual name");
      assert.equal(metadata.facts.forged, undefined);
      assert.deepEqual(metadata.facts.members, raw.members);
      const links = await tx.execute(sql`select snapshot_id,purpose from provider_snapshot_links where entity_type='media-item' and entity_id=${String(item.id)}`);
      assert.deepEqual(links.map(row => [row.snapshot_id, row.purpose]), [[snapshot.id, "primary"]]);
      const genres = await tx.execute(sql`select external_genre_id from genre_request_media_items where media_item_id=${item.id}`);
      assert.deepEqual(genres.map(row => row.external_genre_id), [genreId]);
      const musicians = await tx.execute(sql`select r.external_creator_id,cr.code from creator_request_media_items o join creator_requests r on r.id=o.request_id join creator_roles cr on cr.id=o.role_id where o.media_item_id=${item.id}`);
      assert.deepEqual(musicians.map(row => [row.external_creator_id, row.code]).sort(), [[memberId, "musician"]].sort());
      const jobs = await tx.execute(sql`select type from job_runs where payload->>'mediaItemId'=${String(item.id)}`);
      assert.equal(jobs.filter(row => row.type === "media.musicbrainz-discography").length, 1);
      assert.equal(jobs.some(row => row.type === "media.metadata-backfill"), false);
      const parts = await tx.execute(sql`select id from title_parts where media_item_id=${item.id}`);
      assert.equal(parts.length, 0);
      throw rollback;
    }), error => error === rollback);
  } finally { await getDbClient().end(); }
});
