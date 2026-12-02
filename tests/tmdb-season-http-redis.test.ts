import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createClient } from "redis";
import { createTmdbSeasonHttp } from "../src/lib/providers/tmdb-season-http";

// Explicit isolated Redis only. Never falls back to REDIS_URL.
const redisUrl = process.env.TMDB_SEASON_HTTP_TEST_REDIS_URL;
const identity = { seriesId: "1399", seasonId: "3624", seasonNumber: 1 };
const options = () => ({ accessToken: "fixture-token", signal: new AbortController().signal, timeoutMs: 2000, maxMib: 1, beforeRequest: async () => {} });

test("real Redis coordinates season HTTP quiet interval, cooldown and lock ownership across processes", { skip: !redisUrl, timeout: 25000 }, async () => {
  const prefix = `test:tmdb:seasons:${randomUUID()}`;
  const client = createClient({ url: redisUrl });
  client.on("error", () => {});
  await client.connect();
  const dir = await mkdtemp(path.join(tmpdir(), "tmdb-season-http-"));
  const worker = path.join(dir, "worker.ts");
  const children = new Set<ChildProcess>();
  await writeFile(worker, `
import { createClient } from ${JSON.stringify(path.join(process.cwd(), "node_modules/redis/dist/index.js"))};
import { createTmdbSeasonHttp } from ${JSON.stringify(path.join(process.cwd(), "src/lib/providers/tmdb-season-http.ts"))};
const prefix = process.env.SEASON_TEST_PREFIX!;
const redis = createClient({url:process.env.TMDB_SEASON_HTTP_TEST_REDIS_URL});
redis.on('error',()=>{});
const identity = ${JSON.stringify(identity)};
const pause = (ms:number) => new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
 await redis.connect();
 try {
  const http = createTmdbSeasonHttp({prefix,redis:async()=>redis,fetch:async()=>{
   await redis.rPush(prefix+':events',JSON.stringify({kind:'start',at:Date.now(),pid:process.pid}));
   return new Response(new ReadableStream({start(controller){
    controller.enqueue(new TextEncoder().encode('{}'));
    setTimeout(()=>{void redis.rPush(prefix+':events',JSON.stringify({kind:'end',at:Date.now(),pid:process.pid})).then(()=>controller.close());},70);
   }}),{headers:{'content-type':'application/json'}});
  }});
  const options = {accessToken:'fixture-token',signal:new AbortController().signal,timeoutMs:2000,maxMib:1,beforeRequest:async()=>{}};
  if(process.env.SEASON_TEST_MODE==='lock'){
   await redis.incr(prefix+':lock-ready');
   const deadline=Date.now()+5000;
   while(!(await redis.get(prefix+':lock-go'))){if(Date.now()>deadline)throw new Error('test barrier timed out');await pause(10);}
   try{await http.withSeasonLock(identity,options.signal,2000,async()=>{
    await redis.incr(prefix+':lock-work');await pause(250);return true;
   });console.log('locked');}
   catch(e){if((e as {code:string}).code!=='tmdb-season-deferred')throw e;console.log('deferred');}
  }else if(process.env.SEASON_TEST_MODE==='blocked'){
   try{await http.season(identity,options);throw new Error('shared cooldown bypassed');}
   catch(e){if((e as {code:string}).code!=='tmdb-season-deferred')throw e;console.log('deferred');}
  }else{
   const deadline=Date.now()+10000;
   for(;;){try{await http.season(identity,options);break;}
    catch(e){if((e as {code:string}).code!=='tmdb-season-deferred'||Date.now()>deadline)throw e;await pause((e as {deferSeconds:number}).deferSeconds*1000);}
   }
  }
 }finally{await redis.close();}
}
main().catch(()=>{console.error('Season HTTP Redis child failed');process.exitCode=1;});
`);
  const run = (mode = "request") => new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, ["--conditions=react-server", "--import", path.join(process.cwd(), "node_modules/tsx/dist/loader.mjs"), worker], {
      env: { ...process.env, TMDB_SEASON_HTTP_TEST_REDIS_URL: redisUrl, SEASON_TEST_PREFIX: prefix, SEASON_TEST_MODE: mode }, stdio: ["ignore", "pipe", "pipe"],
    });
    children.add(child);
    let output = "", errors = "";
    child.stdout!.on("data", chunk => { output += chunk; });
    child.stderr!.on("data", chunk => { errors += chunk; });
    child.on("error", reject);
    child.on("close", code => {
      children.delete(child);
      if (code === 0) resolve(output.trim());
      else reject(new Error(`Season HTTP child exit ${code}: ${errors.replace(/redis[s]?:\/\/[^\s]+/g, "[redacted]").slice(0, 500)}`));
    });
  });
  try {
    await Promise.all([run(), run()]);
    const events = (await client.lRange(`${prefix}:events`, 0, -1)).map(value => JSON.parse(value) as { kind: string; at: number; pid: number });
    const starts = events.filter(event => event.kind === "start").sort((a, b) => a.at - b.at);
    assert.equal(starts.length, 2);
    assert.equal(new Set(starts.map(event => event.pid)).size, 2);
    const firstEnd = events.find(event => event.kind === "end" && event.pid === starts[0].pid)!;
    assert.ok(starts[1].at - firstEnd.at >= 2000, `quiet interval ${starts[1].at - firstEnd.at}ms`);
    assert.equal(await client.exists(`${prefix}:active`), 0);

    const locks = [run("lock"), run("lock")];
    const barrierDeadline = Date.now() + 5000;
    while (Number(await client.get(`${prefix}:lock-ready`)) < 2) {
      assert.ok(Date.now() < barrierDeadline, "both child processes must reach the lock barrier");
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    await client.set(`${prefix}:lock-go`, "1", { PX: 5000 });
    assert.deepEqual((await Promise.all(locks)).sort(), ["deferred", "locked"]);
    assert.equal(await client.get(`${prefix}:lock-work`), "1");

    const http = createTmdbSeasonHttp({ prefix, redis: async () => client });
    const lockKey = `${prefix}:season:1399:1`;
    await assert.rejects(http.withSeasonLock(identity, options().signal, 1000, async () => {
      const ttl = await client.pTTL(lockKey);
      assert.ok(ttl > 59000 && ttl <= 61000, `season lock TTL ${ttl}`);
      await client.set(lockKey, "successor", { PX: 3000 });
      return "stale result";
    }), { code: "tmdb-season-deferred" });
    assert.equal(await client.get(lockKey), "successor", "stale owner must not unlock a replacement lease");

    for (const [status, retryAfter] of [[429, "17"], [503, new Date(Date.now() + 30000).toUTCString()]] as const) {
      await client.del([`${prefix}:interval`, `${prefix}:cooldown`]);
      const limited = createTmdbSeasonHttp({ prefix, redis: async () => client, fetch: async () => new Response(null, { status, headers: { "retry-after": retryAfter } }) });
      await assert.rejects(limited.season(identity, options()), { code: `http-${status}`, transient: true });
      const ttl = await client.pTTL(`${prefix}:cooldown`);
      assert.ok(ttl > (status === 429 ? 15000 : 25000) && ttl <= (status === 429 ? 17000 : 30000), `shared cooldown TTL ${ttl}`);
      assert.equal(await run("blocked"), "deferred");
      assert.equal(await client.lLen(`${prefix}:events`), 4, "cooldown prevents a different process from reaching fetch");
    }
  } finally {
    for (const child of children) child.kill("SIGKILL");
    await client.del(["active", "interval", "cooldown", "events", "lock-work", "lock-ready", "lock-go", "season:1399:1"].map(suffix => `${prefix}:${suffix}`));
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});
