import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import postgres from "postgres";
import { createClient } from "redis";
import { getTableColumns } from "drizzle-orm";
import { jobs, jobRuns } from "../src/db/schema";
import { fetchProviderRequest } from "../src/lib/covers/provider-request-budget";
import { PROVIDER_QUOTA_ALERTS_PENDING_KEY, parseProviderQuotaAlert, providerQuotaAlertSubject } from "../src/lib/covers/provider-quota-alert-model";

// Owns disposable services. Never connects to the application's configured databases.
const enabled = process.env.PROVIDER_QUOTA_TEST === "1";
const pgName = `zadrotto-quota-pg-${process.pid}`, redisName = `zadrotto-quota-redis-${process.pid}`;
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", timeout: 30000 }).trim();
let pgStarted = false, redisStarted = false;
let pg: ReturnType<typeof postgres>;
let redis: ReturnType<typeof createClient>;
let appDb: typeof import("../src/db");
let recover: typeof import("../src/lib/covers/provider-quota-alerts").recoverProviderQuotaAlerts;
let persist: typeof import("../src/db/queries/provider-quota-alerts").persistProviderQuotaAlert;
const previousDbUrl = process.env.DATABASE_URL;
const limits = (manual = 2, background = 2, second = 100) => [{ providerCode: "tmdb", searchesPerDay: manual, backgroundRequestsPerDay: background, backgroundRequestsPerSecond: second }] as const;
const ok: typeof fetch = async () => new Response(null, { status: 204 });
const request = (mode: "interactive" | "background", rows = limits(), fetch = ok) => fetchProviderRequest("tmdb", "https://api.themoviedb.org/fixture", {}, { mode, limits: rows, redis: async () => redis, fetch });
const pending = async () => Object.values(await redis.hGetAll(PROVIDER_QUOTA_ALERTS_PENDING_KEY)).map(raw => parseProviderQuotaAlert(raw)!);

describe("provider daily quota signals", { skip: !enabled }, () => {
  before(async () => {
    docker("run", "--rm", "-d", "--name", pgName, "-e", "POSTGRES_PASSWORD=quota-test", "-p", "127.0.0.1::5432", "postgres:18"); pgStarted = true;
    docker("run", "--rm", "-d", "--name", redisName, "-p", "127.0.0.1::6379", "redis:7-alpine"); redisStarted = true;
    const pgPort = Number(docker("port", pgName, "5432/tcp").split(":").at(-1));
    const redisPort = Number(docker("port", redisName, "6379/tcp").split(":").at(-1));
    pg = postgres({ host: "127.0.0.1", port: pgPort, username: "postgres", password: "quota-test", database: "postgres", max: 4, onnotice() {} });
    for (let attempt = 0; ; attempt++) {
      try { await pg`select 1`; break; } catch (error) { if (attempt > 30) throw error; await new Promise(resolve => setTimeout(resolve, 100)); }
    }
    redis = createClient({ url: `redis://127.0.0.1:${redisPort}` }); redis.on("error", () => {}); await redis.connect();
    process.env.DATABASE_URL = `postgres://postgres:quota-test@127.0.0.1:${pgPort}/postgres`;
    appDb = await import("../src/db");
    ({ recoverProviderQuotaAlerts: recover } = await import("../src/lib/covers/provider-quota-alerts"));
    ({ persistProviderQuotaAlert: persist } = await import("../src/db/queries/provider-quota-alerts"));
    await pg.unsafe(`
      create table admin_users(id integer primary key);
      insert into admin_users values(1),(2);
      create table domain_events(id uuid primary key default gen_random_uuid(),type text not null,
        schema_version integer not null default 1,actor_author_id integer,aggregate_type text not null,
        aggregate_id text not null,payload jsonb not null,occurred_at timestamptz not null default now());
      create table domain_event_outbox(event_id uuid primary key references domain_events(id),dispatched_at timestamptz,
        next_attempt_at timestamptz default now(),created_at timestamptz default now(),updated_at timestamptz default now());
      create table job_runs(${Object.values(getTableColumns(jobRuns)).map(c => `"${c.name}" ${c.getSQLType()}`).join(",")});
      create table jobs(${Object.values(getTableColumns(jobs)).map(c => `"${c.name}" ${c.getSQLType()}`).join(",")}, unique(code));
      create table notification_transport_routes(code text primary key,transport_codes jsonb,
        constraint notification_transport_routes_code_check check(code in ('submission_created','bug_report_created','auto_moderation_approved')));
      create table notification_transport_settings(code text primary key,enabled boolean,chat_ids jsonb);
      insert into notification_transport_settings values('telegram',true,'["100","200"]');
      create table notifications(id serial primary key,recipient_type text,recipient_id integer,type text,title text,body text,
        entity_type text,entity_id text,read_at timestamptz,created_at timestamptz default now());
      create table notification_transport_outbox(event_id uuid,transport text,recipient text,status text default 'pending',
        attempts integer default 0,next_attempt_at timestamptz default now(),lease_token uuid,lease_expires_at timestamptz,
        delivered_at timestamptz,last_error text,created_at timestamptz default now(),updated_at timestamptz default now(),
        primary key(event_id,transport,recipient));
    `);
    const migration = readFileSync("drizzle/0038_provider_quota_alerts.sql", "utf8");
    for (const statement of migration.split("--> statement-breakpoint")) await pg.unsafe(statement);
  });
  after(async () => {
    if (appDb) await appDb.getDbClient().end({ timeout: 2 });
    if (previousDbUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousDbUrl;
    if (redis?.isOpen) await redis.close();
    if (pg) await pg.end({ timeout: 2 });
    if (pgStarted) docker("stop", pgName);
    if (redisStarted) docker("stop", redisName);
  });
  it("migration enables the route for the connected transport and registers recovery", async () => {
    assert.deepEqual((await pg`select transport_codes from notification_transport_routes where code='provider_daily_quota_exhausted'`)[0].transport_codes, ["telegram"]);
    const [job] = await pg`select type,cron_expression,enabled from jobs where code='provider-quota-alerts'`;
    assert.deepEqual(job, { type: "provider.quota-alerts", cron_expression: "* * * * *", enabled: true });
  });
  it("records the last allowed daily request atomically and never repeats the same quota signal", async () => {
    await redis.flushDb();
    await request("interactive"); assert.equal((await pending()).length, 0);
    const raced = await Promise.allSettled([request("interactive"), request("interactive")]);
    assert.equal(raced.filter(result => result.status === "fulfilled").length, 1);
    let rows = await pending(); assert.equal(rows.length, 1); assert.equal(rows[0].mode, "interactive"); assert.equal(rows[0].used, 2);
    assert.equal(await redis.ttl(PROVIDER_QUOTA_ALERTS_PENDING_KEY), -1);
    await Promise.all([recover({ redis: async () => redis }), recover({ redis: async () => redis })]);
    assert.equal((await pending()).length, 0);
    await assert.rejects(request("interactive"), { code: "provider-daily-limit" });
    assert.equal((await pending()).length, 0);
    assert.equal((await pg`select count(*)::int as n from domain_events`)[0].n, 1);
    assert.equal((await pg`select count(*)::int as n from domain_event_outbox`)[0].n, 1);
    await request("background"); await request("background");
    rows = await pending(); assert.equal(rows.length, 1); assert.equal(rows[0].mode, "background");
    await recover({ redis: async () => redis });
    assert.equal((await pg`select count(*)::int as n from domain_events`)[0].n, 2);
    // Raising and exhausting a quota on the same UTC day is a distinct fact.
    await request("interactive", limits(3));
    assert.equal((await pending())[0].limit, 3);
    await recover({ redis: async () => redis });
  });
  it("does not alert for configured pauses, second limits, upstream 429 or Redis outages", async () => {
    await redis.flushDb();
    await assert.rejects(request("background", limits(20,0)), { code: "provider-background-paused" });
    await request("background", limits(20,20,1));
    await assert.rejects(request("background", limits(20,20,1)), { code: "provider-rate-limit" });
    await assert.rejects(request("interactive", limits(20,20), async () => new Response(null, { status: 429, headers: { "Retry-After": "1" } })), { code: "provider-rate-limit" });
    assert.equal((await pending()).length, 0);
    await assert.rejects(fetchProviderRequest("tmdb", "https://fixture", {}, { mode: "interactive", limits: limits(), redis: async () => null, fetch: ok }), { code: "rate-limit-unavailable" });
  });
  it("keeps pending state on PG rollback and recovers after UTC rollover without duplicate events", async () => {
    await redis.flushDb(); await request("interactive", limits(1));
    const [row] = await pending();
    await pg`create function reject_quota_outbox() returns trigger language plpgsql as 'begin raise exception ''fixture outbox failure''; end'`;
    await pg`create trigger reject_quota_outbox before insert on domain_event_outbox for each row execute function reject_quota_outbox()`;
    await assert.rejects(recover({ redis: async () => redis }));
    assert.equal((await pending()).length, 1);
    assert.equal((await pg`select count(*)::int as n from domain_events where payload->>'limit'='1'`)[0].n, 0);
    await pg`drop trigger reject_quota_outbox on domain_event_outbox`; await pg`drop function reject_quota_outbox()`;
    const yesterday = { ...row, windowStart: row.windowStart - 86400000 };
    await redis.hSet(PROVIDER_QUOTA_ALERTS_PENDING_KEY, providerQuotaAlertSubject(yesterday), JSON.stringify(yesterday));
    await recover({ redis: async () => redis });
    assert.equal((await pending()).length, 0);
    await Promise.all([persist(yesterday), persist(yesterday)]);
    assert.equal((await pg`select count(*)::int as n from domain_events where aggregate_id=${providerQuotaAlertSubject(yesterday)}`)[0].n, 1);
  });
  it("creates admin inbox and transport outbox messages from the quota event", async () => {
    const { notificationDomainEventConsumer } = await import("../src/lib/notifications/consumer");
    const [event] = await pg`select * from domain_events order by occurred_at limit 1`;
    await appDb.db.transaction(tx => notificationDomainEventConsumer.handle(tx, {
      id: event.id, type: event.type, actorAuthorId: null, aggregateType: event.aggregate_type,
      aggregateId: event.aggregate_id, payload: event.payload, occurredAt: event.occurred_at, schemaVersion: 1,
    }));
    assert.equal((await pg`select count(*)::int as n from notifications where type='provider.daily-quota-exhausted' and recipient_type='admin'`)[0].n, 2);
    const messages = await pg`select recipient,transport from notification_transport_outbox order by recipient`;
    assert.deepEqual(messages.map(row => [row.recipient,row.transport]), [["100","telegram"],["200","telegram"]]);
  });
});
