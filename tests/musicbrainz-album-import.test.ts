import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { test } from "node:test";
import vm from "node:vm";
import postgres from "postgres";
import ts from "typescript";
import type { MusicBrainzAlbum } from "../src/lib/providers/musicbrainz-adapter";

// Explicit disposable, fully migrated DB only. Never falls back to DATABASE_URL.
const testUrl = process.env.MUSICBRAINZ_ALBUM_IMPORT_TEST_DATABASE_URL;
test("MusicBrainz album imports preserve identity and editorial data, serialize concurrent imports and roll back links atomically", { skip: !testUrl }, async t => {
  const previousUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = testUrl!;
  const sql = postgres(testUrl!, { max: 4, onnotice() {} });
  const appDb = await import("../src/db");
  const require = createRequire(import.meta.url);
  // Next resolves this marker to an empty module in server code.
  const serverOnly = registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(specifier === "server-only" ? "next/dist/compiled/server-only/empty.js" : specifier, context);
    },
  });
  t.after(() => serverOnly.deregister());
  const artist = randomUUID();
  const secondArtist = randomUUID();
  const albumId = randomUUID();
  const failedAlbumId = randomUUID();
  const mixedAlbumId = randomUUID();
  const unofficialAlbumId = randomUUID();
  const liveAlbumId = randomUUID();
  const broadcastAlbumId = randomUUID();
  const guardedAlbumId = randomUUID();
  const batchFirstAlbumId = randomUUID();
  const workAnchorId = randomUUID();
  const rivalWorkAnchorId = randomUUID();
  const allAlbumIds = [albumId, failedAlbumId, mixedAlbumId, unofficialAlbumId, liveAlbumId, broadcastAlbumId, guardedAlbumId, batchFirstAlbumId, workAnchorId, rivalWorkAnchorId];
  const runIds: number[] = [];
  let afterPartAttach: (() => void) | undefined;
  let beforeAlbumRead: (() => Promise<void>) | undefined;
  const fixtureCode = `mb-album-test-${randomUUID()}`;
  const itemIds: number[] = [];
  let authorId: number | undefined;
  let profileId: number | undefined;
  const albums = new Map<string, MusicBrainzAlbum>(allAlbumIds.map(id => [id, {
    id, name: "Shared album", aliases: [], genres: [],
    credits: [{ id: artist, name: "Artist one" }, { id: secondArtist, name: "Artist two" }],
    release_mbid: randomUUID(), cover_release_mbid: null, cover_id: "9007199254740993",
    first_release_date: "2001-02-30", track_count: 7, medium_count: 2,
    primary_type: "Album", secondary_types: [], has_official_release: true, release_status: "Official", release_date: "2001-03-01", formats: ["CD"],
  }]));
  for (const id of [workAnchorId, rivalWorkAnchorId]) albums.get(id)!.credits = [];
  albums.get(mixedAlbumId)!.release_status = "Bootleg";
  albums.get(unofficialAlbumId)!.has_official_release = false;
  albums.get(liveAlbumId)!.secondary_types = ["Live"];
  albums.get(broadcastAlbumId)!.primary_type = "Broadcast";
  const relativePath = (filename: string, name: string) => `../${filename.slice(0, filename.lastIndexOf("/"))}/${name.slice(2)}`;
  const loadWithProvider = <T>(filename: string): T => {
    const sandboxModule = { exports: {} as T };
    const code = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(code, { module: sandboxModule, exports: sandboxModule.exports, Date, console, AbortSignal, AbortController,
      require(name: string) {
        if (name === "server-only") return {};
        if (name === "./musicbrainz-sql" || name === "@/lib/providers/musicbrainz-sql") return {
          ...require("../src/lib/providers/musicbrainz-sql"),
          getMusicBrainzCanonicalArtistId: async (id: string) => id,
          getMusicBrainzAlbum: async (id: string) => { await beforeAlbumRead?.(); return albums.get(id) ?? null; },
          getMusicBrainzReleaseGroupRedirects: async () => [],
        };
        if (name === "@/db") return appDb;
        if (name === "@/db/queries/provider-snapshots") {
          const actual = require("../src/db/queries/provider-snapshots") as typeof import("../src/db/queries/provider-snapshots");
          return { ...actual, attachPartProviderSnapshot: async (...args: Parameters<typeof actual.attachPartProviderSnapshot>) => {
            const result = await actual.attachPartProviderSnapshot(...args);
            afterPartAttach?.();
            return result;
          } };
        }
        if (name.startsWith("@/")) return require(`../src/${name.slice(2)}`);
        if (name.startsWith("./")) return require(relativePath(filename, name));
        return require(name);
      },
    }, { filename });
    return sandboxModule.exports;
  };
  const { importMusicBrainzAlbums } = loadWithProvider<typeof import("../src/lib/providers/musicbrainz-album-import")>("src/lib/providers/musicbrainz-album-import.ts");
  const run = (mediaItemId: number, artistMbid = artist, releaseGroupMbids = [albumId], options: { signal?: AbortSignal; jobGuard?: { runId: number; lockToken: string }; checkpoint?: Record<string, unknown> } = {}) => importMusicBrainzAlbums({
    mediaItemId, artistMbid, releaseGroupMbids, actor: { kind: "system" }, ...options,
  });
  try {
    [profileId] = (await sql`INSERT INTO author_access_profiles(code,name) VALUES(${fixtureCode},'Test') RETURNING id`).map(row => row.id);
    [authorId] = (await sql`INSERT INTO authors(code,name,access_profile_id) VALUES(${fixtureCode},'Test',${profileId!}) RETURNING id`).map(row => row.id);
    for (const [index, mbid] of [artist, secondArtist].entries()) {
      const [item] = await sql`INSERT INTO media_items(code,title,media_type) VALUES(${`${fixtureCode}-${index}`},'Test artist','music') RETURNING id`;
      itemIds.push(item.id);
      await sql`INSERT INTO media_item_metadata(media_item_id,source_provider,source_external_id) VALUES(${item.id},'musicbrainz',${mbid})`;
    }
    const [first, concurrent] = await Promise.all([run(itemIds[0]), run(itemIds[0], artist, [albumId, albumId])]);
    assert.deepEqual([...first], [...concurrent]);
    const partId = first[0];
    assert.equal((await sql`SELECT count(*)::int AS count FROM title_parts WHERE media_item_id=${itemIds[0]}`)[0].count, 1);
    const [part] = await sql`SELECT * FROM title_parts WHERE id=${partId}`;
    assert.equal(part.type, "album");
    assert.equal(part.number, 1);
    assert.equal(part.air_date, null, "invalid full dates must remain raw facts only");
    assert.equal(part.facts.firstReleaseDate, "2001-02-30");
    assert.equal(part.facts.coverId, "9007199254740993");
    await sql`UPDATE title_parts SET name='Editorial name',description='Editorial description',facts='{"manual":true}'::jsonb,number=8,sort_order=42,year=1999,air_date='1999-01-02',episode_count=12,cover_url='/manual-cover',cover_thumb_url='/manual-thumb',poster_source_url='https://example.invalid/manual' WHERE id=${partId}`;
    await sql`INSERT INTO ratings(media_item_id,part_id,author_id,score) VALUES(${itemIds[0]},${partId},${authorId!},80)`;
    const [review] = await sql`INSERT INTO contributions(type,author_id,primary_media_item_id,part_id,status) VALUES('review',${authorId!},${itemIds[0]},${partId},'published') RETURNING id`;
    await sql`INSERT INTO contribution_reviews(contribution_id,title,body) VALUES(${review.id},'Review title','Preserved review')`;
    const [beforeReimport] = await sql`SELECT * FROM title_parts WHERE id=${partId}`;
    albums.get(albumId)!.name = "Changed provider name";
    assert.deepEqual([...await run(itemIds[0])], [partId]);
    const [preserved] = await sql`SELECT * FROM title_parts WHERE id=${partId}`;
    assert.deepEqual(preserved, beforeReimport);
    assert.equal((await sql`SELECT body FROM contribution_reviews WHERE contribution_id=${review.id}`)[0].body, "Preserved review");
    assert.equal((await sql`SELECT score FROM ratings WHERE part_id=${partId}`)[0].score, 80);
    const [otherPartId] = await run(itemIds[1], secondArtist);
    assert.notEqual(otherPartId, partId);
    const links = await sql`SELECT l.media_item_id,l.part_id,l.snapshot_id FROM provider_part_snapshot_links l JOIN provider_snapshots s ON s.id=l.snapshot_id WHERE s.external_id=${albumId} ORDER BY l.media_item_id`;
    assert.equal(links.length, 2);
    assert.equal(links[0].snapshot_id, links[1].snapshot_id, "raw snapshot is shared; parent-scoped parts remain separate");
    assert.deepEqual(new Set(links.map(row => row.part_id)), new Set([partId, otherPartId]));

    await t.test("works reserve their anchor and confirmed release groups independently from artist discographies", async () => {
      const { prepareMusicBrainzWorkForm } = loadWithProvider<typeof import("../src/db/queries/musicbrainz-works")>("src/db/queries/musicbrainz-works.ts");
      const prepare = async (anchor: string, include: string[], exclude: string[], id: number) => {
        const formData = new FormData();
        formData.set("musicBrainzWork", JSON.stringify({ anchor, include, exclude }));
        const save = await prepareMusicBrainzWorkForm(formData, "music", id);
        assert.ok(save);
        return save;
      };
      const workIds: number[] = [];
      for (const suffix of ["work", "rival"]) {
        const [item] = await sql`INSERT INTO media_items(code,title,media_type) VALUES(${`${fixtureCode}-${suffix}`},'Work','music') RETURNING id`;
        workIds.push(item.id);
        itemIds.push(item.id);
      }
      const anchors = [workAnchorId, rivalWorkAnchorId];
      const saves = await Promise.all(workIds.map((id, index) => prepare(anchors[index], [albumId], [liveAlbumId], id)));
      const outcomes = await Promise.allSettled(saves.map((save, index) => appDb.db.transaction(tx => save(tx, workIds[index]))));
      const winnerIndex = outcomes.findIndex(result => result.status === "fulfilled");
      const loser = outcomes.find(result => result.status === "rejected");
      assert.notEqual(winnerIndex, -1);
      assert.match(String(loser?.reason), /music-work-(pending|conflict)/);
      const workId = workIds[winnerIndex];
      const anchor = anchors[winnerIndex];
      const releases = await sql`SELECT media_item_id, release_group_mbid, excluded FROM musicbrainz_work_releases WHERE media_item_id IN ${sql(workIds)}`;
      assert.deepEqual(new Map(releases.map(row => [row.release_group_mbid, [row.media_item_id, row.excluded]])), new Map([
        [anchor, [workId, false]],
        [albumId, [workId, false]],
        [liveAlbumId, [workId, true]],
      ]));
      const jobs = await sql`SELECT type FROM job_runs WHERE payload->>'mediaItemId' IN ${sql(workIds.map(String))}`;
      assert.deepEqual(jobs.map(row => row.type), ["media.musicbrainz-work-import"]);

      const workReleaseIds = [anchor, albumId];
      const artistCredits = albums.get(albumId)!.credits;
      const savedAnchor = albums.get(anchor)!;
      albums.delete(anchor);
      albums.get(albumId)!.credits = [];
      try {
        const imported = await importMusicBrainzAlbums({
          mediaItemId: workId, workAnchorMbid: anchor, releaseGroupMbids: workReleaseIds, actor: { kind: "system" },
        });
        assert.equal(imported.length, workReleaseIds.length);
      } finally {
        albums.set(anchor, savedAnchor);
        albums.get(albumId)!.credits = artistCredits;
      }
      assert.equal((await sql`SELECT count(*)::int AS count FROM provider_snapshot_links l JOIN provider_snapshots s ON s.id=l.snapshot_id
        WHERE l.entity_type='media-item' AND l.entity_id=${String(workId)} AND l.purpose='primary' AND s.external_id=${anchor}`)[0].count, 1);
      assert.deepEqual(new Set((await sql`SELECT external_id FROM title_parts WHERE media_item_id=${workId}`).map(row => row.external_id)), new Set(workReleaseIds));
      assert.equal((await sql`SELECT name FROM title_parts WHERE id=${partId}`)[0].name, "Editorial name");

      const update = await prepare(anchor, [liveAlbumId], [albumId], workId);
      await appDb.db.transaction(tx => update(tx, workId));
      assert.deepEqual(new Map((await sql`SELECT release_group_mbid, excluded FROM musicbrainz_work_releases WHERE media_item_id=${workId}`)
        .map(row => [row.release_group_mbid, row.excluded])), new Map([[anchor, false], [liveAlbumId, false], [albumId, true]]));
      const staleImport = await importMusicBrainzAlbums({
        mediaItemId: workId, workAnchorMbid: anchor, releaseGroupMbids: workReleaseIds, actor: { kind: "system" },
      });
      assert.equal(staleImport.length, 0, "a stale import cannot add back an excluded release");
      const liveAlbum = albums.get(liveAlbumId)!;
      const liveCredits = liveAlbum.credits;
      liveAlbum.credits = [];
      try {
        await importMusicBrainzAlbums({
          mediaItemId: workId, workAnchorMbid: anchor, releaseGroupMbids: [anchor, liveAlbumId], actor: { kind: "system" },
        });
      } finally {
        liveAlbum.credits = liveCredits;
      }
      assert.deepEqual(new Set((await sql`SELECT external_id FROM title_parts WHERE media_item_id=${workId}`).map(row => row.external_id)),
        new Set([anchor, liveAlbumId]));
      assert.equal((await sql`SELECT name FROM title_parts WHERE id=${partId}`)[0].name, "Editorial name");
    });

    assert.deepEqual([...await run(itemIds[0], artist, [unofficialAlbumId, liveAlbumId, broadcastAlbumId])], []);
    const [mixedPartId] = await run(itemIds[0], artist, [mixedAlbumId]);
    const [mixed] = await sql`SELECT facts,episode_count,number,sort_order FROM title_parts WHERE id=${mixedPartId}`;
    assert.equal(mixed.number, 9);
    assert.equal(mixed.sort_order, 43);
    assert.equal(mixed.episode_count, null);
    for (const key of ["releaseMbid", "releaseDate", "releaseStatus", "mediumCount"]) assert.equal(mixed.facts[key] ?? null, null, key);
    assert.equal(mixed.facts.coverId, "9007199254740993");
    const [rawMixed] = await sql`SELECT payload FROM provider_snapshots WHERE external_id=${mixedAlbumId}`;
    assert.equal(rawMixed.payload.release_status, "Bootleg");
    assert.equal(rawMixed.payload.track_count, 7);
    assert.equal(rawMixed.payload.medium_count, 2);
    assert.deepEqual(rawMixed.payload.formats, ["CD"]);

    await assert.rejects(run(itemIds[0], artist, Array.from({ length: 51 }, () => albumId)), /MUSICBRAINZ_BATCH_TOO_LARGE/);
    await assert.rejects(run(itemIds[0], randomUUID(), [batchFirstAlbumId]), /MUSICBRAINZ_ALBUM_ARTIST_MISMATCH/);
    const newRun = async () => {
      const token = randomUUID();
      const [row] = await sql`INSERT INTO job_runs(type,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds,lock_token,lock_expires_at,queue,priority)
        VALUES('media.musicbrainz-discography-sync','{"stage":"before"}'::jsonb,'manual','running',now(),now(),3,60,1,10,${token},now()+interval '5 minutes','background',1) RETURNING id`;
      runIds.push(row.id);
      return { runId: row.id as number, lockToken: token };
    };
    albums.get(guardedAlbumId)!.cover_release_mbid = randomUUID();
    const guard = await newRun();
    const checkpoint = { mediaItemId: itemIds[0], artistMbid: artist, checkpoint: { cursor: { date: "2001", id: guardedAlbumId }, imported: 1 } };
    await run(itemIds[0], artist, [guardedAlbumId], { jobGuard: guard, checkpoint });
    assert.deepEqual((await sql`SELECT payload FROM job_runs WHERE id=${guard.runId}`)[0].payload, checkpoint);
    const posters = await sql`SELECT payload FROM job_runs WHERE type='media.title-part-poster' AND payload->'source'->>'mediaItemId'=${String(itemIds[0])}`;
    assert.equal(posters.length, 1);
    assert.equal(posters[0].payload.source.releaseMbid, albums.get(guardedAlbumId)!.cover_release_mbid);
    assert.equal(posters[0].payload.source.coverId, "9007199254740993");
    await run(itemIds[0], artist, [guardedAlbumId], { jobGuard: guard, checkpoint });
    assert.equal((await sql`SELECT count(*)::int count FROM job_runs WHERE type='media.title-part-poster' AND payload->'source'->>'mediaItemId'=${String(itemIds[0])}`)[0].count, 1);

    const countParts = async () => (await sql`SELECT count(*)::int count FROM title_parts WHERE media_item_id=${itemIds[0]}`)[0].count;
    const previousCount = await countParts();
    const staleGuard = await newRun();
    await sql`UPDATE job_runs SET lock_token=${randomUUID()} WHERE id=${staleGuard.runId}`;
    await assert.rejects(run(itemIds[0], artist, [failedAlbumId], { jobGuard: staleGuard, checkpoint }));
    assert.equal(await countParts(), previousCount);
    assert.deepEqual((await sql`SELECT payload FROM job_runs WHERE id=${staleGuard.runId}`)[0].payload, { stage: "before" });
    const aborted = new AbortController();
    beforeAlbumRead = async () => { aborted.abort(); };
    await assert.rejects(run(itemIds[0], artist, [failedAlbumId], { signal: aborted.signal }));
    beforeAlbumRead = undefined;
    assert.equal(await countParts(), previousCount);
    await sql`UPDATE media_item_metadata SET source_external_id=${randomUUID()} WHERE media_item_id=${itemIds[0]}`;
    await assert.rejects(run(itemIds[0], artist, [failedAlbumId]), /PROVIDER_SOURCE_CHANGED/);
    await sql`UPDATE media_item_metadata SET source_external_id=${artist} WHERE media_item_id=${itemIds[0]}`;
    assert.equal(await countParts(), previousCount);

    const duringWrite = new AbortController();
    const abortGuard = await newRun();
    afterPartAttach = () => { duringWrite.abort(); };
    await assert.rejects(run(itemIds[0], artist, [batchFirstAlbumId, failedAlbumId], { signal: duringWrite.signal, jobGuard: abortGuard, checkpoint }));
    afterPartAttach = undefined;
    assert.equal(await countParts(), previousCount);
    assert.deepEqual((await sql`SELECT payload FROM job_runs WHERE id=${abortGuard.runId}`)[0].payload, { stage: "before" });
    assert.equal((await sql`SELECT count(*)::int count FROM provider_part_snapshot_links l JOIN provider_snapshots s ON s.id=l.snapshot_id WHERE l.media_item_id=${itemIds[0]} AND s.external_id IN ${sql([batchFirstAlbumId, failedAlbumId])}`)[0].count, 0);

    const [deletedItem] = await sql`INSERT INTO media_items(code,title,media_type) VALUES(${`${fixtureCode}-deleted`},'Deleted artist','music') RETURNING id`;
    itemIds.push(deletedItem.id);
    await sql`INSERT INTO media_item_metadata(media_item_id,source_provider,source_external_id) VALUES(${deletedItem.id},'musicbrainz',${artist})`;
    beforeAlbumRead = async () => { await sql`DELETE FROM media_items WHERE id=${deletedItem.id}`; };
    await assert.rejects(run(deletedItem.id, artist, [failedAlbumId]));
    beforeAlbumRead = undefined;
    assert.equal((await sql`SELECT count(*)::int count FROM provider_part_snapshot_links WHERE media_item_id=${deletedItem.id}`)[0].count, 0);

    // Fail after raw-link insertion, while assigning part_id, to prove the entire part/link transaction rolls back.
    await sql.unsafe(`CREATE FUNCTION mb_album_import_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.media_item_id = ${itemIds[0]} AND EXISTS (SELECT 1 FROM provider_snapshots WHERE id=NEW.snapshot_id AND external_id='${failedAlbumId}') THEN RAISE EXCEPTION 'album-link-test-failure'; END IF; RETURN NEW; END $$`);
    await sql.unsafe("CREATE TRIGGER mb_album_import_test_fail BEFORE UPDATE ON provider_part_snapshot_links FOR EACH ROW EXECUTE FUNCTION mb_album_import_test_fail()");
    const rollbackGuard = await newRun();
    await assert.rejects(run(itemIds[0], artist, [batchFirstAlbumId, failedAlbumId], { jobGuard: rollbackGuard, checkpoint }));
    assert.deepEqual((await sql`SELECT payload FROM job_runs WHERE id=${rollbackGuard.runId}`)[0].payload, { stage: "before" });
    assert.equal((await sql`SELECT count(*)::int AS count FROM title_parts WHERE media_item_id=${itemIds[0]} AND external_id IN ${sql([batchFirstAlbumId, failedAlbumId])}`)[0].count, 0);
    assert.equal((await sql`SELECT count(*)::int AS count FROM provider_part_snapshot_links l JOIN provider_snapshots s ON s.id=l.snapshot_id WHERE l.media_item_id=${itemIds[0]} AND s.external_id=${failedAlbumId}`)[0].count, 0);
    assert.equal((await sql`SELECT count(*)::int AS count FROM provider_snapshots WHERE external_id=${failedAlbumId}`)[0].count, 1, "unattached raw evidence survives rollback");
  } finally {
    await sql.unsafe("DROP TRIGGER IF EXISTS mb_album_import_test_fail ON provider_part_snapshot_links");
    await sql.unsafe("DROP FUNCTION IF EXISTS mb_album_import_test_fail()");
    if (itemIds.length) {
      await sql`DELETE FROM job_runs WHERE type='media.title-part-poster' AND payload->'source'->>'mediaItemId' IN ${sql(itemIds.map(String))}`;
      await sql`DELETE FROM job_runs WHERE type='media.musicbrainz-work-import' AND payload->>'mediaItemId' IN ${sql(itemIds.map(String))}`;
      await sql`DELETE FROM provider_snapshot_links WHERE entity_type='media-item' AND entity_id IN ${sql(itemIds.map(String))}`;
      await sql`DELETE FROM contributions WHERE primary_media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM ratings WHERE media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM provider_part_snapshot_links WHERE media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM title_parts WHERE media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM media_items WHERE id IN ${sql(itemIds)}`;
    }
    await sql`DELETE FROM provider_snapshots WHERE external_id IN ${sql(allAlbumIds)}`;
    if (runIds.length) await sql`DELETE FROM job_runs WHERE id IN ${sql(runIds)}`;
    if (authorId) await sql`DELETE FROM authors WHERE id=${authorId}`;
    if (profileId) await sql`DELETE FROM author_access_profiles WHERE id=${profileId}`;
    await sql.end({ timeout: 2 });
    await appDb.dbClient.end({ timeout: 2 });
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  }
});
