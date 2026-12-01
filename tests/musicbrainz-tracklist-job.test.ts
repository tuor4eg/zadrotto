import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { test } from "node:test";
import ts from "typescript";
import { JobError, type JobHandlerDefinition } from "@/lib/jobs/types";
import { MusicBrainzTracklistError, type TracklistPayload } from "@/lib/providers/musicbrainz-tracklist";
import * as tracklist from "@/lib/providers/musicbrainz-tracklist";
import * as adapter from "@/lib/providers/musicbrainz-adapter";
import * as values from "@/lib/providers/snapshot-values";

const id = "83d91898-7763-47d7-b03b-b92132375c47";
const raw = { id, title: "Album", media: [] };
const snapshot = { id: 8, payload: raw, payloadHash: values.snapshotHash(raw) };
const target = { partId: 1, mediaItemId: 2, releaseMbid: id, attempts: 2 };
type Applied = { error?: {code: string; attempts: number; nextRetryAt: string}; tracks?: unknown[]; checkpoint: Record<string,unknown> };
function fixture(options: { disabled?: boolean; cached?: boolean; shared?: {code:string;attempts:number;at:string;nextRetryAt:string}; failure?: Error; count?: number; appliedCount?: number } = {}) {
  const events: string[] = [], applied: Applied[] = [], saved: Array<Record<string,unknown>> = [];
  let claimed = 0, requests = 0;
  const queries = {
    claimMusicBrainzTracklist: async () => ++claimed <= (options.count ?? 1) ? target : null,
    saveTracklistProgress: async (_guard: unknown, _limit: number, checkpoint: Record<string,unknown>) => { events.push(`save:${checkpoint.attempts}`); saved.push(structuredClone(checkpoint)); },
    readTracklistProgress: async () => saved.at(-1) ?? null,
    getSharedMusicBrainzTracklistError: async () => options.shared ?? null,
    applyMusicBrainzTracklist: async (input: Applied) => { events.push("apply"); applied.push(input); return options.appliedCount ?? 1; },
  };
  const snapshots = {
    getProviderSnapshot: async () => options.cached ? snapshot : null,
    providerRequestStartedAt: async () => new Date(),
    saveProviderSnapshot: async () => { events.push("snapshot"); return snapshot; },
  };
  const http = { musicBrainzHttp: {
    withReleaseLock: async (_id: string, signal: AbortSignal, _timeout: number, work: (signal:AbortSignal)=>Promise<unknown>) => { events.push("lock"); try { return await work(signal); } finally { events.push("unlock"); } },
    release: async (_id: string, input: {beforeRequest:()=>Promise<void>}) => {
      await input.beforeRequest(); events.push("http"); requests++;
      if (options.failure) throw options.failure;
      return raw;
    },
  } };
  const require = createRequire(import.meta.url);
  const sandboxModule = { exports: {} as { musicBrainzTracklistHandler: JobHandlerDefinition<TracklistPayload> } };
  const code = ts.transpileModule(readFileSync("src/lib/providers/musicbrainz-tracklist-job.ts","utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { AbortSignal, module:sandboxModule,exports:sandboxModule.exports,Date,console,require(name:string) {
    if(name === "server-only") return {};
    if(name === "@/db/queries/cover-settings") return { getCoverProviderSettings:async()=>options.disabled ? [] : [{providerCode:"musicbrainz",mediaType:"music",enabled:true}],getCoverSettings:async()=>({providerRequestTimeoutMs:1000,providerResponseMaxMib:1}) };
    if(name === "@/db/queries/musicbrainz-tracklists") return queries;
    if(name === "@/db/queries/provider-snapshots") return snapshots;
    if(name === "@/lib/jobs/types") return {JobError};
    if(name === "./musicbrainz-http") return http;
    if(name === "./musicbrainz-adapter") return adapter;
    if(name === "./snapshot-values") return values;
    if(name === "./musicbrainz-tracklist") return tracklist;
    return require(name);
  } });
  const executeRaw = (limit=2, override: Record<string,unknown> = {}) => sandboxModule.exports.musicBrainzTracklistHandler.execute({payload:tracklist.parseMusicBrainzTracklistPayload({limit,...override}),runId:3,lockToken:"lease",signal:new AbortController().signal,attempt:1,jobId:null,source:"manual"});
  const execute = async (limit=2, override: Record<string,unknown> = {}) => { try { await executeRaw(limit,override); } catch(error) { if (!(error instanceof JobError && error.code === "tracklists-continue")) throw error; } };
  return {execute,executeRaw,events,applied,saved,get requests(){return requests;}};
}
test("disabled provider checkpoints without claiming or HTTP",async()=>{
  const f=fixture({disabled:true}); await f.execute();
  assert.equal(f.requests,0); assert.equal(f.applied.length,0); assert.equal(f.saved.at(-1)?.stage,"provider-disabled");
  assert.equal(f.events.includes("lock"),false);
});
test("valid RAW cache applies normalized tracks without HTTP or release lock",async()=>{
  const f=fixture({cached:true}); await f.execute();
  assert.equal(f.requests,0); assert.equal(f.events.includes("lock"),false);
  assert.equal(f.applied.length,1); assert.ok(f.applied[0].checkpoint);
  assert.equal(f.saved.at(-1)?.cached,1); assert.equal(f.saved.at(-1)?.attempts,0);
});
test("future shared release error inherits backoff without HTTP attempt",async()=>{
  const shared={code:"http-500",attempts:5,at:new Date().toISOString(),nextRetryAt:new Date(Date.now()+60000).toISOString()};
  const f=fixture({shared}); await f.execute();
  assert.equal(f.requests,0); assert.equal(f.applied[0].error,shared);
  assert.equal(f.saved.at(-1)?.cached,1); assert.equal(f.saved.at(-1)?.failed,1); assert.equal(f.saved.at(-1)?.attempts,0);
});
test("attempt budget persists before outgoing request and prevents another request",async()=>{
  const f=fixture({count:5}); await f.execute(1);
  assert.equal(f.requests,1); assert.ok(f.events.indexOf("save:1")<f.events.indexOf("http"));
  assert.equal(f.saved.at(-1)?.stage,"budget-exhausted"); assert.equal(f.saved.at(-1)?.processed,1);
});
test("typed transient failure increases persistent attempts and computes next retry",async()=>{
  const before=Date.now(); const f=fixture({failure:new MusicBrainzTracklistError("http-500",true)}); await f.execute();
  const error=f.applied[0].error!;
  assert.equal(error.code,"http-500"); assert.equal(error.attempts,3);
  assert.ok(Date.parse(error.nextRetryAt)>=before+240000); assert.ok(Date.parse(error.nextRetryAt)<=Date.now()+240000);
  assert.equal(f.saved.at(-1)?.failed,1);
  assert.ok(f.events.indexOf("apply")<f.events.indexOf("unlock"));
});
test("429 persists release failure and checkpoint before deferring the job",async()=>{
  const f=fixture({failure:new MusicBrainzTracklistError("http-429",true,900)});
  await assert.rejects(f.executeRaw(),error=>error instanceof JobError&&error.code==="tracklists-continue"&&error.deferSeconds!>0&&error.deferSeconds!<=120);
  assert.equal(f.requests,1); assert.equal(f.applied[0].error?.code,"http-429"); assert.equal(f.applied[0].checkpoint.failed,1);
  assert.ok(f.events.indexOf("apply")>f.events.indexOf("http"));
  assert.ok(f.events.indexOf("apply")<f.events.indexOf("unlock"), "shared failure must persist before distributed unlock");
});


test("one lease processes one release and cached albums consume their own budget", async () => {
  const f = fixture({ cached: true, count: 100, appliedCount: 3 });
  await f.execute(25, { maxAlbums: 3 });
  assert.equal(f.applied.length, 1);
  assert.equal(f.requests, 0);
  assert.equal(f.saved.at(-1)?.albumsProcessed, 3);
  assert.equal(f.saved.at(-1)?.stage, "album-budget-exhausted");
});
test("wall-clock budget includes time between leases and prevents any further work", async () => {
  const f = fixture({ cached: true });
  await f.execute(25, { checkpoint: { attempts: 0, processed: 0, cached: 0, failed: 0, startedAt: new Date(Date.now() - 121000).toISOString() } });
  assert.equal(f.requests, 0);
  assert.equal(f.applied.length, 0);
  assert.equal(f.saved.at(-1)?.stage, "time-budget-exhausted");
});
