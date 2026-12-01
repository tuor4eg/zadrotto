import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { test } from "node:test";
import postgres from "postgres";
import ts from "typescript";
const url = process.env.MUSICBRAINZ_ALBUM_IMPORT_TEST_DATABASE_URL;
test("CAA poster application fences leases, source and manual edits and keeps RAW for a missing exact image", { skip: !url }, async () => {
  process.env.DATABASE_URL = url!;
  const sql = postgres(url!, { max: 2, onnotice() {} });
  const require = createRequire(import.meta.url);
  const appDb = await import("../src/db");
  const caa = await import("../src/lib/covers/musicbrainz-caa");
  const itemIds: number[] = [], runIds: number[] = [], releases: string[] = [];
  let afterMetadata: (() => Promise<void>) | undefined, afterImage: (() => Promise<void>) | undefined;
  let raw: { images: { id: string; front: boolean; image: string }[] };
  let uploads = 0, downloads = 0, cleanups = 0;
  const sandboxModule = { exports: {} as typeof import("../src/lib/media/title-part-poster-job") };
  const code = ts.transpileModule(readFileSync("src/lib/media/title-part-poster-job.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { module: sandboxModule, exports: sandboxModule.exports, Date, console, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/lib/covers/storage") return {
      async uploadMusicBrainzTitlePartPoster() { uploads++; return { ok: true, coverUrl: "/test/original", coverThumbUrl: "/test/thumb" }; },
      async deleteUploadedCoverFilesIfNeeded() { cleanups++; },
      async uploadTitlePartPoster() { throw new Error("must not use TMDB"); },
    };
    if (name === "@/lib/covers/musicbrainz-caa") return { ...caa,
      async fetchMusicBrainzCaaMetadata() { await afterMetadata?.(); return raw; },
      async fetchMusicBrainzCaaImage() { downloads++; await afterImage?.(); return { body: Buffer.from("image"), contentType: "image/jpeg" }; },
    };
    if (name.startsWith("@/")) return require(`../src/${name.slice(2)}`);
    return require(name);
  } });
  try {
    for (const scenario of ["success", "missing", "manual", "source-changed", "lease-lost"]) {
      afterMetadata = undefined; afterImage = undefined;
      const artistMbid = randomUUID(), releaseMbid = randomUUID(); releases.push(releaseMbid);
      const [item] = await sql`INSERT INTO media_items(code,title,media_type) VALUES(${`caa-runtime-${randomUUID()}`},'Artist','music') RETURNING id`;
      itemIds.push(item.id);
      await sql`INSERT INTO media_item_metadata(media_item_id,source_provider,source_external_id) VALUES(${item.id},'musicbrainz',${artistMbid})`;
      const source = { provider: "musicbrainz" as const, releaseMbid, artistMbid, coverId: "123", mediaItemId: item.id };
      const imageUrl = caa.buildMusicBrainzCaaSourceUrl(source);
      const [part] = await sql`INSERT INTO title_parts(media_item_id,type,number,sort_order,name,source_provider,external_id,poster_source_url) VALUES(${item.id},'album',1,1,'Album','musicbrainz',${randomUUID()},${imageUrl}) RETURNING id`;
      const [run] = await sql`INSERT INTO job_runs(type,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds,lock_token,lock_expires_at) VALUES('media.title-part-poster','{}','event','running',now(),now(),3,120,60,3600,'lease',now()+interval '5 minutes') RETURNING id`;
      runIds.push(run.id);
      raw = { images: [{ id: scenario === "missing" ? "999" : "123", front: true, image: `https://archive.org/download/mbid-${releaseMbid}/cover.jpg` }] };
      if (scenario === "manual") afterMetadata = async () => { await sql`UPDATE title_parts SET cover_url='/manual',cover_thumb_url='/manual-thumb',updated_at=clock_timestamp() WHERE id=${part.id}`; };
      if (scenario === "source-changed") afterImage = async () => { await sql`UPDATE media_item_metadata SET source_external_id=${randomUUID()} WHERE media_item_id=${item.id}`; };
      if (scenario === "lease-lost") afterImage = async () => { await sql`UPDATE job_runs SET lock_token='new-owner' WHERE id=${run.id}`; };
      const before = { uploads, downloads, cleanups };
      const context = { payload: { partId: part.id, imageUrl, source }, runId: run.id, lockToken: "lease", signal: new AbortController().signal, attempt: 1, jobId: null, source: "event" as const };
      if (scenario === "lease-lost") await assert.rejects(sandboxModule.exports.titlePartPosterHandler.execute(context), /STALE_SNAPSHOT_JOB/);
      else await sandboxModule.exports.titlePartPosterHandler.execute(context);
      const [saved] = await sql`SELECT cover_url,cover_thumb_url FROM title_parts WHERE id=${part.id}`;
      assert.equal(saved.cover_url, scenario === "success" ? "/test/original" : scenario === "manual" ? "/manual" : null);
      const links = await sql`SELECT s.api_method FROM provider_part_snapshot_links l JOIN provider_snapshots s ON s.id=l.snapshot_id WHERE l.part_id=${part.id}`;
      if (scenario !== "manual") assert.equal(links[0]?.api_method, "caa.release.images");
      if (["missing", "manual"].includes(scenario)) assert.equal(downloads, before.downloads);
      if (["source-changed", "lease-lost"].includes(scenario)) assert.equal(cleanups, before.cleanups + 1);
      if (scenario === "success") { await sandboxModule.exports.titlePartPosterHandler.execute(context); assert.equal(uploads, before.uploads + 1); }
    }
  } finally {
    if (itemIds.length) {
      await sql`DELETE FROM provider_part_snapshot_links WHERE media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM title_parts WHERE media_item_id IN ${sql(itemIds)}`;
      await sql`DELETE FROM media_items WHERE id IN ${sql(itemIds)}`;
    }
    if (releases.length) await sql`DELETE FROM provider_snapshots WHERE external_id IN ${sql(releases)}`;
    if (runIds.length) await sql`DELETE FROM job_runs WHERE id IN ${sql(runIds)}`;
    await sql.end(); await appDb.getDbClient().end();
  }
});
