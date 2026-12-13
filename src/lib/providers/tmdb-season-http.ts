import { fetchProviderRequest, ProviderRequestDeferredError, providerPriorityKey, PROVIDER_PRIORITY_LUA } from "@/lib/covers/provider-request-budget";
import { randomUUID } from "node:crypto";
import { getRedisClient } from "@/lib/services/redis";
import { JobError } from "@/lib/jobs/types";
import { boundedJson } from "./book-fetch";
import { describeTmdbSeasonSource, TmdbSeasonEpisodesError, tmdbSeasonRetryAfter, type SeasonIdentity } from "./tmdb-season-episodes";
import type { JSONValue } from "./types";

type Redis = NonNullable<Awaited<ReturnType<typeof getRedisClient>>>;
const UNLOCK = "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0";
const ACQUIRE = `${PROVIDER_PRIORITY_LUA}
if hasInteractiveRequests(KEYS[4]) then return 'interactive-priority' end
local c=redis.call('PTTL',KEYS[3]); if c>0 then return c end
local a=redis.call('PTTL',KEYS[1]); if a>0 then return math.min(a,2000) end
local w=redis.call('PTTL',KEYS[2]); if w>0 then return w end
redis.call('SET',KEYS[1],ARGV[1],'PX',ARGV[2]); return 0`;
const RELEASE = `if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
redis.call('SET',KEYS[2],'1','PX',2000);redis.call('DEL',KEYS[1]);return 1`;
const COOLDOWN = "if redis.call('PTTL',KEYS[1])<tonumber(ARGV[1]) then redis.call('SET',KEYS[1],'1','PX',ARGV[1]) end return 1";
const deferred = (seconds = 60) => new JobError("tmdb-season-deferred", "Ожидание доступности загрузки серий.", { deferSeconds: seconds });

export function createTmdbSeasonHttp(deps: { redis?: () => Promise<Redis | null>; fetch?: typeof fetch; prefix?: string } = {}) {
  const prefix = deps.prefix ?? "tmdb:season-episodes:v1";
  async function redis() {
    try { const result = await (deps.redis ?? getRedisClient)(); if (result) return result; } catch { /* Fail closed. */ }
    throw deferred();
  }
  return {
    async withSeasonLock<T>(identity: SeasonIdentity, signal: AbortSignal, timeoutMs: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
      describeTmdbSeasonSource(identity);
      const client = await redis(), owner = randomUUID(), key = `${prefix}:season:${identity.seriesId}:${identity.seasonNumber}`, ttl = timeoutMs + 60000;
      signal.throwIfAborted();
      let acquired;
      try { acquired = await client.set(key, owner, { NX: true, PX: ttl }); } catch { throw deferred(); }
      if (!acquired) throw deferred(2);
      try {
        const activeSignal = AbortSignal.any([signal, AbortSignal.timeout(ttl - 1000)]);
        const result = await work(activeSignal);
        activeSignal.throwIfAborted();
        let current;
        try { current = await client.get(key); } catch { throw deferred(); }
        if (current !== owner) throw deferred(2);
        return result;
      } finally { await client.eval(UNLOCK, { keys: [key], arguments: [owner] }).catch(() => undefined); }
    },
    async season(identity: SeasonIdentity, options: { accessToken: string; timeoutMs: number; maxMib: number; signal: AbortSignal; beforeRequest: () => Promise<void> }): Promise<JSONValue> {
      describeTmdbSeasonSource(identity);
      const client = await redis(), owner = randomUUID(), keys = [`${prefix}:active`, `${prefix}:interval`, `${prefix}:cooldown`, providerPriorityKey("tmdb")];
      options.signal.throwIfAborted();
      let wait;
      try { wait = await client.eval(ACQUIRE, { keys, arguments: [owner, String(options.timeoutMs + 10000)] }); } catch { throw deferred(); }
      if (wait === "interactive-priority") throw new ProviderRequestDeferredError("provider-interactive-priority", 1);
      if (typeof wait !== "number" || !Number.isSafeInteger(wait) || wait < 0) throw deferred();
      if (wait > 0) throw deferred(Math.max(1, Math.ceil(wait / 1000)));
      const signal = AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs)]);
      let sent = false;
      try {
        const beforeRequest = async () => { await options.beforeRequest(); signal.throwIfAborted(); sent = true; };
        const url = `https://api.themoviedb.org/3/tv/${identity.seriesId}/season/${identity.seasonNumber}?language=ru-RU`;
        const init = { redirect: "error" as const, signal, headers: { Authorization: `Bearer ${options.accessToken}`, accept: "application/json" } };
        const response = deps.fetch
          ? await (async () => { await beforeRequest(); return deps.fetch!(url, init); })()
          : await fetchProviderRequest("tmdb", url, init, { mode: "background", requestTimeoutMs: options.timeoutMs, beforeRequest });
        if (!response.ok) {
          const retryAfter = tmdbSeasonRetryAfter(response.headers.get("retry-after"));
          await response.body?.cancel();
          if ([429, 503].includes(response.status)) {
            try { await client.eval(COOLDOWN, { keys: [keys[2]], arguments: [String(retryAfter * 1000)] }); } catch { throw deferred(); }
          }
          throw new TmdbSeasonEpisodesError(`http-${response.status}`, response.status === 429 || response.status >= 500, [429, 503].includes(response.status) ? retryAfter : 0);
        }
        if (!/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")) { await response.body?.cancel(); throw new TmdbSeasonEpisodesError("invalid-season-response"); }
        return await boundedJson(response, options.maxMib);
      } catch (error) {
        options.signal.throwIfAborted();
        if (error instanceof ProviderRequestDeferredError || error instanceof JobError || error instanceof TmdbSeasonEpisodesError) throw error;
        if (error instanceof SyntaxError) throw new TmdbSeasonEpisodesError("invalid-season-response");
        if (error instanceof Error && error.message.startsWith("Слишком большой")) throw new TmdbSeasonEpisodesError("http-response-too-large");
        throw new TmdbSeasonEpisodesError(signal.aborted ? "http-timeout" : "http-network", true);
      } finally { await client.eval(sent ? RELEASE : UNLOCK, { keys: keys.slice(0, 2), arguments: [owner] }).catch(() => undefined); }
    },
  };
}
export const tmdbSeasonHttp = createTmdbSeasonHttp();
