import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { test } from "node:test";
import postgres from "postgres";

// Dedicated disposable and fully migrated DB. The test also supplies a minimal MusicBrainz catalog.
const databaseUrl = process.env.MUSICBRAINZ_WORK_CREATOR_TEST_DATABASE_URL;

test("work tracklist refresh aggregates creators, preserves manual roles and applies creator requests", { skip: !databaseUrl }, async t => {
  const serverOnly = registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(specifier === "server-only" ? "next/dist/compiled/server-only/empty.js" : specifier, context);
    },
  });
  t.after(() => serverOnly.deregister());
  process.env.DATABASE_URL = databaseUrl!;
  process.env.COVER_PROVIDER_CREDENTIALS_KEY = randomUUID();
  const sql = postgres(databaseUrl!, { onnotice() {} });
  const { db, dbClient } = await import("../src/db");
  const { encryptProviderCredentials } = await import("../src/lib/providers/credential-crypto");
  const { closeMusicBrainzClient } = await import("../src/lib/providers/musicbrainz");
  const { applyMusicBrainzTracklist, claimMusicBrainzTracklist } = await import("../src/db/queries/musicbrainz-tracklists");
  const { syncMusicBrainzWorkCreators } = await import("../src/db/queries/musicbrainz-work-creators");
  const { applyCreatorRequest, resolveCreatorRequest } = await import("../src/db/queries/creator-requests");
  const { describeMusicBrainzReleaseSource } = await import("../src/lib/providers/musicbrainz-adapter");
  const { snapshotHash } = await import("../src/lib/providers/snapshot-values");
  const { saveProviderSnapshot } = await import("../src/db/queries/provider-snapshots");
  const artist = randomUUID(), anchor = randomUUID(), group = randomUUID(), edition = randomUUID();
  const secondEdition = randomUUID();
  const various = "89ad4ac3-39f7-470e-963a-56509c546377";
  const name = `SQL Artist ${artist}`;
  const credential = encryptProviderCredentials({ dsn: databaseUrl! })!;
  let itemId = 0;
  let runId = 0;
  try {
    await sql`CREATE TABLE artists (id uuid PRIMARY KEY, name text NOT NULL, artist_type text, begin_date text)`;
    await sql`CREATE TABLE artist_aliases (artist_id uuid NOT NULL, name text NOT NULL, locale text, is_primary boolean)`;
    await sql`INSERT INTO provider_credentials (purpose, provider_code, encrypted_payload, key_hint)
      VALUES ('content', 'musicbrainz', ${credential}, 'fixture')`;
    await sql`INSERT INTO artists VALUES (${artist}, ${name}, 'Person', '1975')`;
    await sql`INSERT INTO artist_aliases VALUES (${artist}, 'Имя из SQL', 'ru', true)`;
    const [item] = await sql`INSERT INTO media_items(code,title,media_type,publication_status)
      VALUES (${`mb-work-creators-${anchor}`},'Work','music','published') RETURNING id`;
    itemId = item.id;
    await sql`INSERT INTO media_item_metadata(media_item_id,source_provider,source_external_id,facts)
      VALUES (${itemId},'musicbrainz',${anchor},'{"musicBrainzWork":true}'::jsonb)`;
    await sql`INSERT INTO musicbrainz_work_releases(media_item_id,release_group_mbid) VALUES (${itemId},${anchor}),(${itemId},${group})`;
    const [part] = await sql`INSERT INTO title_parts(media_item_id,type,number,sort_order,name,source_provider,external_id,facts)
      VALUES (${itemId},'album',1,1,'Editorial name','musicbrainz',${anchor},${sql.json({
        releaseMbid: edition, tracklist: [], tracklistReleaseMbid: edition, musicBrainzAuthorVersion: null,
        credits: [{ id: various, name: "Various Artists" }, { id: artist, name: "Credit Name" }],
      })}) RETURNING id`;
    await sql`INSERT INTO title_parts(media_item_id,type,number,sort_order,name,source_provider,external_id,facts)
      VALUES (${itemId},'album',2,2,'Second edition','musicbrainz',${group},${sql.json({
        releaseMbid: secondEdition, tracklist: [], tracklistReleaseMbid: secondEdition, musicBrainzAuthorVersion: 2,
        musicBrainzAuthorCredits: [{ externalId: artist, roleCode: "librettist", creditName: "Credit Name" }],
      })})`;
    const lockToken = randomUUID();
    const [run] = await sql`INSERT INTO job_runs(type,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,
      retry_base_seconds,retry_max_seconds,lock_token,lock_expires_at,queue,priority)
      VALUES ('media.musicbrainz-tracklists','{}','manual','running',now(),now(),3,120,1,10,${lockToken},now()+interval '5 minutes','background',1)
      RETURNING id`;
    runId = run.id;
    const guard = { runId, lockToken };
    const signal = new AbortController().signal;
    const legacy = { id: edition, title: "Work", media: [] };
    const legacySnapshot = await saveProviderSnapshot({
      ...describeMusicBrainzReleaseSource(edition),
      requestParams: { version: 1, inc: "recordings+artist-credits", fmt: "json" },
      payload: legacy, payloadHash: snapshotHash(legacy), contentType: "application/json",
      requestStartedAt: new Date(), fetchedAt: new Date(),
    }, guard);
    const target = await claimMusicBrainzTracklist(guard, signal);
    assert.equal(target?.partId, part.id);
    const apply = { releaseMbid: edition, guard, signal, limit: 10, origin: target!,
      checkpoint: { attempts: 1, processed: 0, cached: 0, failed: 0 } };
    const at = new Date().toISOString();
    await applyMusicBrainzTracklist({ ...apply, error: { at, nextRetryAt: at, attempts: 1, code: "http-503" } });
    const [afterFailure] = await sql`SELECT facts FROM title_parts WHERE id=${part.id}`;
    assert.deepEqual(afterFailure.facts.tracklist, []);
    assert.equal(afterFailure.facts.musicBrainzAuthorVersion, null);

    const payload = {
      id: edition, title: "Work", media: [],
      relations: [{ type: "composer", artist: { id: artist, name: "Credit Name" } }],
    };
    const snapshot = await saveProviderSnapshot({ ...describeMusicBrainzReleaseSource(edition), payload, payloadHash: snapshotHash(payload),
      contentType: "application/json", requestStartedAt: new Date(), fetchedAt: new Date() }, guard);
    const fromCache = { ...apply, ref: { id: snapshot.id, payloadHash: snapshot.payloadHash } };
    assert.notEqual(snapshot.id, legacySnapshot.id);
    await sql`DELETE FROM provider_credentials WHERE provider_code='musicbrainz' AND encrypted_payload=${credential}`;
    await assert.rejects(applyMusicBrainzTracklist(fromCache), /MUSICBRAINZ_missing-credentials/);
    const [afterSqlFailure] = await sql`SELECT facts FROM title_parts WHERE id=${part.id}`;
    assert.equal(afterSqlFailure.facts.musicBrainzAuthorVersion, null);
    await sql`INSERT INTO provider_credentials (purpose, provider_code, encrypted_payload, key_hint)
      VALUES ('content', 'musicbrainz', ${credential}, 'fixture')`;
    assert.equal(await applyMusicBrainzTracklist(fromCache), 1);
    assert.equal(await applyMusicBrainzTracklist(fromCache), 0);
    const [savedPart] = await sql`SELECT name, facts FROM title_parts WHERE id=${part.id}`;
    assert.equal(savedPart.name, "Editorial name");
    assert.equal(savedPart.facts.musicBrainzAuthorVersion, 2);
    assert.equal(savedPart.facts.tracklistError, undefined);

    const [request] = await sql`SELECT id,external_creator_name FROM creator_requests WHERE provider='musicbrainz' AND external_creator_id=${artist}`;
    assert.equal(request.external_creator_name, name);
    assert.equal((await sql`SELECT id FROM creator_requests WHERE provider='musicbrainz' AND external_creator_id=${various}`).length, 0);
    await resolveCreatorRequest({ requestId: request.id, decision: "create", autoApprove: true });
    assert.equal((await applyCreatorRequest(request.id)).processed, 1);
    const roles = () => sql`SELECT r.code,r.name,e.is_manual,c.birth_date,c.name_ru FROM entry_creators e
      JOIN creator_roles r ON r.id=e.role_id JOIN creators c ON c.id=e.creator_id WHERE e.entry_id=${itemId} ORDER BY r.code`;
    const imported = await roles();
    assert.deepEqual(imported.map(row => row.code), ["composer", "librettist"]);
    assert.ok(imported.every(row => row.name_ru === "Имя из SQL" && row.birth_date === "1975"));

    await sql`INSERT INTO entry_creators(entry_id,creator_id,role_id,is_manual)
      SELECT ${itemId}, b.creator_id, r.id, true FROM provider_creator_bindings b CROSS JOIN creator_roles r
      WHERE b.provider='musicbrainz' AND b.external_creator_id=${artist} AND r.code='musician'`;
    await sql`UPDATE entry_creators SET is_manual=true WHERE entry_id=${itemId}
      AND role_id=(SELECT id FROM creator_roles WHERE code='composer')`;
    await sql`UPDATE musicbrainz_work_releases SET excluded=true WHERE media_item_id=${itemId} AND release_group_mbid=${group}`;
    await sql`UPDATE title_parts SET facts=facts || ${sql.json({ releaseMbid: randomUUID() })}::jsonb WHERE id=${part.id}`;
    await db.transaction(tx => syncMusicBrainzWorkCreators(tx, itemId, anchor));
    assert.deepEqual((await roles()).map(row => [row.code, row.is_manual]), [["composer", true], ["musician", true]]);
  } finally {
    if (itemId) {
      await sql`DELETE FROM provider_snapshot_links WHERE entity_type='media-item' AND entity_id=${String(itemId)}`;
      await sql`DELETE FROM provider_part_snapshot_links WHERE media_item_id=${itemId}`;
      await sql`DELETE FROM title_parts WHERE media_item_id=${itemId}`;
      await sql`DELETE FROM media_items WHERE id=${itemId}`;
    }
    await sql`DELETE FROM provider_credentials WHERE provider_code='musicbrainz' AND encrypted_payload=${credential}`;
    await sql`DELETE FROM provider_snapshots WHERE provider_code='musicbrainz' AND external_id IN (${edition},${anchor})`;
    if (runId) await sql`DELETE FROM job_runs WHERE id=${runId}`;
    await sql`DROP TABLE IF EXISTS artist_aliases, artists`;
    await closeMusicBrainzClient();
    await sql.end({ timeout: 2 });
    await dbClient.end({ timeout: 2 });
  }
});
