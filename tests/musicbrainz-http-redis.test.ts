import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createClient } from "redis";
import { createMusicBrainzHttp } from "@/lib/providers/musicbrainz-http";

const redisUrl = process.env.MUSICBRAINZ_HTTP_TEST_REDIS_URL ?? process.env.REDIS_URL;
const id = "83d91898-7763-47d7-b03b-b92132375c47";
test("isolated Redis multiprocess global quiet interval, cooldown and release owner tokens", { skip: !redisUrl, timeout: 20000 }, async () => {
  const prefix = `test:musicbrainz:http:${randomUUID()}`;
  const client = createClient({ url: redisUrl });
  client.on("error", () => {});
  await client.connect();
  const dir = await mkdtemp(path.join(tmpdir(), "musicbrainz-http-"));
  const worker = path.join(dir, "worker.ts");
  const modulePath = path.join(process.cwd(), "src/lib/providers/musicbrainz-http.ts");
  const redisPath = path.join(process.cwd(), "node_modules/redis/dist/index.js");
  await writeFile(worker, `
import { createClient } from ${JSON.stringify(redisPath)};
import { createMusicBrainzHttp } from ${JSON.stringify(modulePath)};
const prefix = process.env.MB_TEST_PREFIX!;
const redis = createClient({url:process.env.MB_TEST_REDIS});
redis.on('error',()=>{});
async function main(){
await redis.connect();
const http = createMusicBrainzHttp({intervalSeconds:async()=>2,prefix,redis:async()=>redis,fetch:async()=>{
await redis.rPush(prefix+':events',JSON.stringify({kind:'start',at:Date.now(),pid:process.pid}));
return new Response(new ReadableStream({start(controller){
controller.enqueue(new TextEncoder().encode('{}'));
setTimeout(()=>{void redis.rPush(prefix+':events',JSON.stringify({kind:'end',at:Date.now(),pid:process.pid})).then(()=>controller.close());},70);
}}),{headers:{'content-type':'application/json'}});
}});
if(process.env.MB_TEST_MODE==='lock'){
try{await http.withReleaseLock(${JSON.stringify(id)},new AbortController().signal,2000,async()=>{
await redis.incr(prefix+':lock-work'); await new Promise(resolve=>setTimeout(resolve,700)); return true;
}); console.log('locked');}catch(e){if((e as {code:string}).code!=='musicbrainz-http-deferred')throw e;console.log('deferred');}
}else for(;;){
try{await http.release(${JSON.stringify(id)},{signal:new AbortController().signal,timeoutMs:2000,maxMib:1});break;}
catch(e){if((e as {code:string}).code!=='musicbrainz-http-deferred')throw e;await new Promise(resolve=>setTimeout(resolve,(e as {deferSeconds:number}).deferSeconds*1000));}
}
await redis.close();
}
main().catch(()=>{console.error('HTTP Redis child failed');process.exit(1)});
`);
  const run = (mode = "release") => new Promise<string>((resolve,reject) => {
    const child = spawn(process.execPath, ["--import", path.join(process.cwd(), "node_modules/tsx/dist/loader.mjs"), worker], { env: { ...process.env, MB_TEST_PREFIX: prefix, MB_TEST_REDIS: redisUrl, MB_TEST_MODE: mode, SITE_URL: "https://gikoteka.test" }, stdio: ["ignore","pipe","pipe"] });
    let output = "", errors = "";
    child.stdout.on("data", chunk => { output += chunk; });
    child.stderr.on("data", chunk => { errors += chunk; });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(output.trim()) : reject(new Error(`HTTP child exit ${code}: ${errors.replace(/redis[s]?:\/\/[^\s]+/g,"[redacted]").slice(0,600)}`)));
  });
  try {
    await Promise.all([run(),run(),run()]);
    const events = (await client.lRange(`${prefix}:events`,0,-1)).map(value => JSON.parse(value) as {kind:string;at:number;pid:number});
    const starts = events.filter(e => e.kind === "start").sort((a,b) => a.at-b.at);
    assert.equal(starts.length,3);
    assert.equal(new Set(starts.map(e => e.pid)).size,3);
    for (let i=1;i<starts.length;i++) {
      const end = events.find(e => e.kind === "end" && e.pid === starts[i-1].pid)!;
      assert.ok(starts[i].at-end.at >= 2000, `quiet interval ${starts[i].at-end.at}ms`);
    }
    const results = await Promise.all([run("lock"),run("lock")]);
    assert.deepEqual(results.sort(),["deferred","locked"]);
    assert.equal(await client.get(`${prefix}:lock-work`),"1");
    const http = createMusicBrainzHttp({ intervalSeconds:async()=>2, prefix, redis: async () => client });
    await assert.rejects(http.withReleaseLock(id,new AbortController().signal,1000,async () => {
      await client.set(`${prefix}:release:${id}`,"new-owner",{PX:3000}); return true;
    }), { code: "musicbrainz-http-deferred" });
    assert.equal(await client.get(`${prefix}:release:${id}`),"new-owner", "stale owner must not unlock successor");
    await client.del(`${prefix}:interval`); // Independent cooldown scenario after completed worker interval checks.
    const date = new Date(Date.now()+60000).toUTCString();
    const limited = createMusicBrainzHttp({ intervalSeconds:async()=>2, prefix, redis: async () => client, fetch: async () => new Response(null,{status:503,headers:{"retry-after":date}}) });
    await assert.rejects(limited.release(id,{signal:new AbortController().signal,timeoutMs:1000,maxMib:1}), { code: "http-503", transient: true });
    const cooldownTtl = await client.pTTL(`${prefix}:cooldown`);
    assert.ok(cooldownTtl > 55000 && cooldownTtl <= 60000, `shared cooldown TTL ${cooldownTtl}`);
    let fetched = false;
    const blocked = createMusicBrainzHttp({intervalSeconds:async()=>2,prefix,redis:async()=>client,fetch:async()=>{fetched=true;return Response.json({});}});
    await assert.rejects(blocked.release(id,{signal:new AbortController().signal,timeoutMs:1000,maxMib:1}), { code: "musicbrainz-http-deferred" });
    assert.equal(fetched,false);
  } finally {
    // Delete only the exact keys owned by this random test namespace, never FLUSHDB/FLUSHALL.
    await client.del(["active","interval","cooldown","events","lock-work",`release:${id}`].map(suffix=>`${prefix}:${suffix}`));
    await client.close();
    await rm(dir,{recursive:true,force:true});
  }
});
