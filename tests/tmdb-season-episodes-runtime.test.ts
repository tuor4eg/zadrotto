import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { PgDialect } from "drizzle-orm/pg-core";
import { describeTmdbSeasonSource, type SeasonIdentity, type SeasonEpisodesCheckpoint } from "../src/lib/providers/tmdb-season-episodes";
import { snapshotHash } from "../src/lib/providers/snapshot-values";

// Owns a disposable PostgreSQL container. Never uses the application's DATABASE_URL.
test("TMDB season episodes: migrated storage, fairness, refresh, RAW, guards and query plans", { skip: process.env.TMDB_SEASONS_DB_TEST !== "1" }, async t => {
  const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", timeout: 30000 }).trim();
  const container = `gikoteka-season-test-${process.pid}`;
  const previous = process.env.DATABASE_URL;
  let client: ReturnType<typeof postgres> | undefined;
  let appDb: typeof import("../src/db") | undefined;
  docker("run", "--rm", "-d", "--name", container, "-e", "POSTGRES_PASSWORD=season-test", "-p", "127.0.0.1::5432", "postgres:18");
  try {
    const port = Number(docker("port", container, "5432/tcp").split(":").at(-1));
    const url = `postgres://postgres:season-test@127.0.0.1:${port}/postgres`;
    const sql = client = postgres(url, { max: 4, connect_timeout: 2, onnotice() {} });
    for (let attempt = 0;; attempt++) {
      try { await sql`select 1`; break; } catch (error) { if (attempt > 30) throw error; await new Promise(resolve => setTimeout(resolve, 100)); }
    }
    const migrationClient = postgres(url, { max: 1, onnotice() {} });
    try { await migrate(drizzle(migrationClient), { migrationsFolder: "drizzle" }); } finally { await migrationClient.end(); }
    process.env.DATABASE_URL = url;
    appDb = await import("../src/db");
    const { claimTmdbSeasonEpisodes: claim, applyTmdbSeasonEpisodes: apply, buildTmdbSeasonClaimQuery } = await import("../src/db/queries/tmdb-season-episodes");
    const { saveProviderSnapshot } = await import("../src/db/queries/provider-snapshots");
    await sql`update provider_settings set enabled=true where media_type='series' and provider_code='tmdb'`;
    const payload = { limit: 25, maxSeasons: 100, maxRuntimeSeconds: 120 };
    const checkpoint: SeasonEpisodesCheckpoint = { attempts: 1, processed: 1, cached: 0, failed: 0, seasonsProcessed: 1, startedAt: new Date().toISOString() };
    const signal = () => new AbortController().signal;
    const guard = async () => {
      const lockToken = randomUUID();
      const [run] = await sql`insert into job_runs(type,queue,priority,payload,source,status,scheduled_for,available_at,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds,lock_token,lock_expires_at)
        values('media.tmdb-season-episodes','background',0,'{}','manual','running',now(),now(),3,300,1,10,${lockToken},now()+interval '5 minutes') returning id`;
      return { runId: run.id as number, lockToken };
    };
    const pauseOthers = () => sql`update media_items set metadata_search_disabled=true where media_type='series'`;
    const series = async (options: { seriesId?: string; publication?: string; disabled?: boolean; status?: string; currentSeason?: unknown } = {}) => {
      const [row] = await sql`insert into media_items(code,title,media_type,publication_status,metadata_search_disabled) values(${randomUUID()},'Season fixture','series',${options.publication ?? "published"},${options.disabled ?? false}) returning id`;
      const seriesId = options.seriesId ?? String(100000 + row.id);
      await sql`insert into media_item_metadata(media_item_id,source_provider,source_external_id,facts) values(${row.id},'tmdb',${seriesId},'{}')`;
      if (options.status) {
        const raw = { id: Number(seriesId), status: options.status, last_episode_to_air: options.currentSeason === undefined ? null : { season_number: options.currentSeason } };
        const snapshot = await saveProviderSnapshot({ providerCode: "tmdb", resourceType: "tv", externalId: seriesId, apiMethod: "tv.details", requestParams: { language: "ru-RU", append_to_response: "aggregate_credits" }, payload: raw, payloadHash: snapshotHash(raw), contentType: "application/json", requestStartedAt: new Date(), fetchedAt: new Date() });
        await sql`insert into provider_snapshot_links(snapshot_id,entity_type,entity_id,purpose) values(${snapshot.id},'media-item',${String(row.id)},'primary')`;
      }
      return { id: row.id as number, seriesId };
    };
    const season = async (owner: { id: number; seriesId: string }, number = 1, facts: Record<string, unknown> = {}, externalId?: string) => {
      const seasonId = externalId ?? String(1000000 + owner.id * 100 + number);
      const [part] = await sql`insert into title_parts(media_item_id,type,number,sort_order,name,source_provider,external_id,facts) values(${owner.id},'season',${number},${number},'Manual season','tmdb',${seasonId},${sql.json({ manual: "keep", ...facts })}) returning id`;
      return { mediaItemId: owner.id, partId: part.id as number, seriesId: owner.seriesId, seasonId, seasonNumber: number };
    };
    const raw = (identity: SeasonIdentity) => ({ id: Number(identity.seasonId), season_number: identity.seasonNumber, episodes: [{ id: Number(identity.seasonId) + 1, show_id: Number(identity.seriesId), season_number: identity.seasonNumber, episode_number: 1, name: "Pilot", runtime: 45, overview: "RAW only" }] });
    const snapshot = async (identity: SeasonIdentity) => {
      const data = raw(identity);
      const saved = await saveProviderSnapshot({ ...describeTmdbSeasonSource(identity), payload: data, payloadHash: snapshotHash(data), contentType: "application/json", requestStartedAt: new Date(), fetchedAt: new Date() });
      return { id: saved.id, payloadHash: saved.payloadHash };
    };
    const facts = async (id: number) => (await sql`select facts from title_parts where id=${id}`)[0].facts;
    const identityOf = (value: SeasonIdentity) => ({ seriesId: value.seriesId, seasonId: value.seasonId, seasonNumber: value.seasonNumber });
    await t.test("migration enables a bounded schedule and active schedule index deduplicates runs", async () => {
      const [job] = await sql`select * from jobs where code='tmdb-season-episodes'`;
      assert.equal(job.enabled, true); assert.equal(job.cron_expression, "*/5 * * * *"); assert.deepEqual(job.payload, payload);
      const first = await guard();
      await sql`update job_runs set job_id=${job.id} where id=${first.runId}`;
      const second = await guard();
      await assert.rejects(sql`update job_runs set job_id=${job.id} where id=${second.runId}`, error => (error as {code:string}).code === "23505");
    });
    await t.test("first fills rotate series, skip ineligible seasons and outrank daily refresh", async () => {
      const big = await series(), small = await series();
      for (let number = 1; number <= 10; number++) await season(big, number);
      const smallPart = await season(small);
      await season(await series({ publication: "private" }));
      await season(await series({ disabled: true }));
      const refreshOwner = await series();
      const refreshed = await season(refreshOwner);
      await sql`update title_parts set facts=${sql.json({ episodes: [], episodesSource: identityOf(refreshed), episodesLoadedAt: "2000-01-01T00:00:00.000Z" })} where id=${refreshed.partId}`;
      const g = await guard();
      assert.equal((await claim(g, signal(), Date.now()+10000))?.mediaItemId, big.id);
      assert.equal((await claim(g, signal(), Date.now()+10000))?.partId, smallPart.partId);
    });
    await t.test("daily refresh skips completed and unknown series and preserves lists on failure", async () => {
      await pauseOthers();
      for (const status of ["Ended", "Canceled", "Planned", undefined]) {
        const completed = await season(await series({ status }));
        await sql`update title_parts set facts=${sql.json({ episodes: [], episodesSource: identityOf(completed), episodesLoadedAt: "2000-01-01T00:00:00.000Z" })} where id=${completed.partId}`;
      }
      const active = await season(await series({ status: "Returning Series", currentSeason: 1 }));
      const originalEpisodes = [{ id: 5, number: 1, name: "Old", runtimeMinutes: 45 }];
      await sql`update title_parts set facts=${sql.json({ manual: "keep", episodes: originalEpisodes, episodesSource: identityOf(active), episodesLoadedAt: "2000-01-01T00:00:00.000Z" })} where id=${active.partId}`;
      const g = await guard(), target = (await claim(g, signal(), Date.now()+10000))!;
      assert.equal(target.partId, active.partId);
      const error = { code: "http-503", at: new Date().toISOString(), attempts: 1, nextRetryAt: new Date(Date.now()+86400000).toISOString(), source: identityOf(target) };
      await apply({ target, error, guard: g, signal: signal(), deadlineAt: Date.now()+10000, payload, checkpoint });
      assert.deepEqual((await facts(active.partId)).episodes, originalEpisodes);
      assert.equal(await claim(g, signal(), Date.now()+10000), null);
    });
    await t.test("refresh only follows last aired season, ignoring old and announced seasons", async () => {
      await pauseOthers();
      const owner = await series({ status: "Returning Series", currentSeason: 2 });
      const parts = await Promise.all([1, 2, 3].map(number => season(owner, number)));
      for (const part of parts) await sql`update title_parts set facts=${sql.json({ episodes: [], episodesSource: identityOf(part), episodesLoadedAt: "2000-01-01T00:00:00.000Z" })} where id=${part.partId}`;
      const g = await guard();
      const target = (await claim(g, signal(), Date.now()+10000))!;
      assert.equal(target.partId, parts[1].partId);
      assert.equal(target.mediaTitle, "Season fixture");
      await sql`update title_parts set facts=jsonb_set(facts,'{episodesLoadedAt}',to_jsonb(${new Date().toISOString()}::text)) where id=${target.partId}`;
      assert.equal(await claim(g, signal(), Date.now()+10000), null);
      await pauseOthers();
      for (const currentSeason of [undefined, null, {}, "invalid", 0]) {
        const part = await season(await series({ status: "Returning Series", currentSeason }));
        await sql`update title_parts set facts=${sql.json({ episodes: [], episodesSource: identityOf(part), episodesLoadedAt: "2000-01-01T00:00:00.000Z" })} where id=${part.partId}`;
      }
      assert.equal(await claim(g, signal(), Date.now()+10000), null);
    });
    await t.test("successful apply binds full RAW, preserves editorial data and concurrent application is idempotent", async () => {
      await pauseOthers();
      const part = await season(await series()), g = await guard();
      const target = (await claim(g, signal(), Date.now()+10000))!, ref = await snapshot(target);
      const input = { target, ref, guard: g, signal: signal(), deadlineAt: Date.now()+10000, payload, checkpoint };
      const results = await Promise.all([apply(input), apply({ ...input, guard: await guard() })]);
      assert.deepEqual(results.sort(), [false, true]);
      const saved = await facts(part.partId);
      assert.equal(saved.manual, "keep"); assert.equal(saved.episodes[0].name, "Pilot"); assert.equal(saved.episodes[0].runtimeMinutes, 45);
      assert.equal((await sql`select name from title_parts where id=${part.partId}`)[0].name, "Manual season");
      assert.equal((await sql`select part_id from provider_part_snapshot_links where snapshot_id=${ref.id}`)[0].part_id, part.partId);
      assert.equal((await sql`select payload from provider_snapshots where id=${ref.id}`)[0].payload.episodes[0].overview, "RAW only");
    });
    await t.test("shared RAW fills another record without HTTP and loss of lease/source prevents application", async () => {
      await pauseOthers();
      const a = await season(await series({ seriesId: "777" }), 1, {}, "888");
      const b = await season(await series({ seriesId: "777" }), 1, {}, "888");
      const ref = await snapshot(a), g = await guard(), target = (await claim(g, signal(), Date.now()+10000))!;
      await sql`update media_item_metadata set source_external_id='999' where media_item_id=${target.mediaItemId}`;
      assert.equal(await apply({ target, ref, guard:g,signal:signal(),deadlineAt:Date.now()+10000,payload,checkpoint }), false);
      const other = (await claim(g, signal(), Date.now()+10000))!;
      assert.equal(other.partId,b.partId);
      await apply({ target:other,ref,guard:g,signal:signal(),deadlineAt:Date.now()+10000,payload,checkpoint });
      assert.equal((await facts(b.partId)).episodes.length,1);
      const expired = await guard();
      await sql`update job_runs set lock_token=${randomUUID()} where id=${expired.runId}`;
      await assert.rejects(apply({target:other,ref,guard:expired,signal:signal(),deadlineAt:Date.now()+10000,payload,checkpoint}));
    });
    await t.test("cancellation, unpublished records, metadata prohibition and deletion cannot apply fetched episodes", async () => {
      for (const change of ["private", "disabled", "deleted", "season-id", "cancelled"] as const) {
        await pauseOthers();
        const part = await season(await series()), g = await guard();
        const target = (await claim(g, signal(), Date.now()+10000))!, ref = await snapshot(target);
        if (change === "private") await sql`update media_items set publication_status='private' where id=${part.mediaItemId}`;
        if (change === "disabled") await sql`update media_items set metadata_search_disabled=true where id=${part.mediaItemId}`;
        if (change === "season-id") await sql`update title_parts set external_id='9999999' where id=${part.partId}`;
        if (change === "deleted") await sql.begin(async tx => {
          await tx`delete from title_parts where media_item_id=${part.mediaItemId}`;
          await tx`delete from media_item_metadata where media_item_id=${part.mediaItemId}`;
          await tx`delete from media_items where id=${part.mediaItemId}`;
        });
        const controller = new AbortController();
        if (change === "cancelled") controller.abort();
        const execute = () => apply({target,ref,guard:g,signal:controller.signal,deadlineAt:Date.now()+10000,payload,checkpoint});
        if (change === "cancelled") await assert.rejects(execute);else assert.equal(await execute(),false);
        assert.equal((await sql`select 1 from provider_part_snapshot_links where snapshot_id=${ref.id}`).length,0);
        if (change !== "deleted") assert.equal((await facts(part.partId)).episodes,undefined);
      }
    });
    await t.test("RAW link failure rolls back episodes and checkpoint atomically", async () => {
      await pauseOthers();
      await season(await series());
      const g=await guard(),target=(await claim(g,signal(),Date.now()+10000))!,ref=await snapshot(target);
      await sql.unsafe(`create function reject_season_link() returns trigger language plpgsql as $$begin raise exception 'test RAW link failure';end$$;
        create trigger reject_season_link before insert on provider_part_snapshot_links for each row execute function reject_season_link();`);
      try {
        await assert.rejects(apply({target,ref,guard:g,signal:signal(),deadlineAt:Date.now()+10000,payload,checkpoint}));
        assert.equal((await facts(target.partId)).episodes,undefined);
        assert.deepEqual((await sql`select payload from job_runs where id=${g.runId}`)[0].payload,{});
      } finally { await sql.unsafe("drop trigger reject_season_link on provider_part_snapshot_links;drop function reject_season_link()"); }
    });
    await t.test("claim access paths at 1000 series / 10000 seasons are measured for pending, fresh and stale data", async () => {
      await pauseOthers();
      await sql.unsafe(`insert into media_items(code,title,media_type,publication_status)
        select 'season-plan-'||i,'Plan series','series','published' from generate_series(1,1000)i;
        insert into media_item_metadata(media_item_id,source_provider,source_external_id,facts)
        select id,'tmdb',(10000000+id)::text,'{}'::jsonb from media_items where code like 'season-plan-%';
        insert into title_parts(media_item_id,type,number,sort_order,source_provider,external_id,facts)
        select m.id,'season',n,n,'tmdb',(10000000+m.id*100+n)::text,'{}'::jsonb
        from media_items m cross join generate_series(1,10)n where m.code like 'season-plan-%';
        analyze media_items;analyze media_item_metadata;analyze title_parts;`);
      writeFileSync("/tmp/tmdb-season-query-plans.jsonl", "");
      const explain = async (stage: string, refresh: boolean) => {
        const compiled = new PgDialect().sqlToQuery(buildTmdbSeasonClaimQuery(refresh));
        const [row] = await sql.unsafe("explain(analyze,buffers,format json) " + compiled.sql, compiled.params as never);
        const plan = row["QUERY PLAN"][0];
        appendFileSync("/tmp/tmdb-season-query-plans.jsonl", JSON.stringify({ stage, refresh, ...plan }) + "\n");
        const indexes = new Set<string>();
        const walk = (node: Record<string, unknown>) => {
          if (typeof node["Index Name"] === "string") indexes.add(node["Index Name"]);
          for (const child of (node.Plans ?? []) as Record<string, unknown>[]) walk(child);
        };
        walk(plan.Plan);
        t.diagnostic(JSON.stringify({ stage, refresh, scale: "1000 series / 10000 seasons", executionMs: plan["Execution Time"], indexes: [...indexes] }));
      };
      await explain("pending",false);
      await sql.unsafe(`update title_parts p set facts=jsonb_build_object('episodes','[]'::jsonb,'episodesSource',jsonb_build_object('seriesId',md.source_external_id,'seasonId',p.external_id,'seasonNumber',p.number),'episodesLoadedAt',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) from media_item_metadata md where md.media_item_id=p.media_item_id;analyze title_parts;`);
      await explain("all fresh",false);
      await explain("all fresh",true);
      await sql.unsafe(`update title_parts set facts=jsonb_set(facts,'{episodesLoadedAt}','"2000-01-01T00:00:00.000Z"'::jsonb) where media_item_id in (select id from media_items where code like 'season-plan-%');analyze title_parts;`);
      await explain("refresh due",true);
    });
  } finally {
    if(appDb) await appDb.getDbClient().end({timeout:2});
    if(client) await client.end({timeout:2});
    if(previous===undefined) delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous;
    docker("stop",container);
  }
});
