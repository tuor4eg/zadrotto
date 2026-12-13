import { resolveMusicBrainzHttpIntervalSeconds } from "./musicbrainz-http-settings";
import { randomUUID } from "node:crypto";
import { version } from "../../../package.json";
import { getRedisClient } from "@/lib/services/redis";
import { getSiteOrigin } from "@/lib/site-url";
import { fetchProviderRequest, ProviderRequestDeferredError, providerPriorityKey, PROVIDER_PRIORITY_LUA } from "@/lib/covers/provider-request-budget";
import { JobError } from "@/lib/jobs/types";
import { boundedJson } from "./book-fetch";
import { MUSICBRAINZ_RELEASE_INC, validateMusicBrainzId } from "./musicbrainz-adapter";
import { MusicBrainzTracklistError } from "./musicbrainz-tracklist";
import type { JSONValue } from "./types";
const ACQUIRE = `${PROVIDER_PRIORITY_LUA}
if hasInteractiveRequests(KEYS[4]) then return {4,1000} end
local c=redis.call('PTTL',KEYS[3]); if c>0 then return {0,c} end
local a=redis.call('PTTL',KEYS[1]); if a>0 then return {3,math.min(a,1000)} end
local w=redis.call('PTTL',KEYS[2]); if w>0 then return {1,w} end
redis.call('SET',KEYS[1],ARGV[1],'PX',ARGV[2]); return {2,0}`;
const RELEASE = `if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
redis.call('SET',KEYS[2],'1','PX',ARGV[2]); redis.call('DEL',KEYS[1]); return 1`;
const COOLDOWN = `if redis.call('PTTL',KEYS[1])<tonumber(ARGV[1]) then redis.call('SET',KEYS[1],'1','PX',ARGV[1]) end return 1`;
const UNLOCK = `if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0`;
type Redis = NonNullable<Awaited<ReturnType<typeof getRedisClient>>>;
const deferred = (seconds = 60) => new JobError("musicbrainz-http-deferred", "Ожидание доступности MusicBrainz HTTP.", { deferSeconds: seconds });
export function musicBrainzRetryAfter(value: string | null, now = Date.now()) {
  if (!value?.trim()) return 60;
  const numeric = Number(value), seconds = Number.isFinite(numeric) ? numeric : (Date.parse(value) - now) / 1000;
  return Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : 60;
}
export function createMusicBrainzHttp(deps: { redis?: () => Promise<Redis | null>; fetch?: typeof fetch; providerRequest?: typeof fetchProviderRequest; prefix?: string; intervalSeconds?: () => Promise<number> } = {}) {
  const prefix = deps.prefix ?? "musicbrainz:ws2:v1";
  async function redis() { try { const r = await (deps.redis ?? getRedisClient)(); if (!r) throw deferred(); return r; } catch { throw deferred(); } }
  return {
    async withReleaseLock<T>(id: string, signal: AbortSignal, timeoutMs: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
      const r = await redis(), owner = randomUUID(), key = `${prefix}:release:${validateMusicBrainzId(id)}`, ttl = timeoutMs + 60000;
      signal.throwIfAborted();
      let acquired: string | null;
      try { acquired = await r.set(key, owner, { NX: true, PX: ttl }); } catch { throw deferred(); }
      if (!acquired) throw deferred(2);
      try {
        const activeSignal = AbortSignal.any([signal, AbortSignal.timeout(ttl - 1000)]);
        const result = await work(activeSignal);
        activeSignal.throwIfAborted();
        let current: string | null;
        try { current = await r.get(key); } catch { throw deferred(); }
        if (current !== owner) throw deferred(2);
        return result;
      }
      finally { await r.eval(UNLOCK, { keys: [key], arguments: [owner] }).catch(() => undefined); }
    },
    async release(id: string, options: { signal: AbortSignal; timeoutMs: number; maxMib: number; beforeRequest?: () => Promise<void> }): Promise<JSONValue> {
      const url = new URL(`https://musicbrainz.org/ws/2/release/${validateMusicBrainzId(id)}`);
      url.search = new URLSearchParams({ inc: MUSICBRAINZ_RELEASE_INC, fmt: "json" }).toString();
      const userAgent = `Gikoteka/${version} (${getSiteOrigin().href})`;
      const intervalMs = resolveMusicBrainzHttpIntervalSeconds(await deps.intervalSeconds?.()) * 1000;
      const r = await redis(), owner = randomUUID(), keys = [`${prefix}:active`, `${prefix}:interval`, `${prefix}:cooldown`, providerPriorityKey("musicbrainz")];
      while (true) {
        options.signal.throwIfAborted();
        let result: unknown;
        try { result = await r.eval(ACQUIRE, { keys, arguments: [owner, String(options.timeoutMs + 10000)] }); } catch { throw deferred(); }
        if (!Array.isArray(result) || result.length !== 2) throw deferred();
        if (Number(result[0]) === 4) throw new JobError("provider-interactive-priority", "Фон уступает провайдера пользовательским запросам.", { deferSeconds: 1 });
        if (Number(result[0]) === 2) break;
        if (Number(result[0]) === 0) throw deferred(Math.max(1, Math.ceil(Number(result[1]) / 1000)));
        // Never occupy a worker while another process owns the gate or its quiet interval.
        throw deferred(Math.max(1, Math.ceil(Number(result[1]) / 1000)));
      }
      const signal = AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs)]);
      let sent = false;
      try {
        const init = { redirect: "error", signal, headers: { accept: "application/json", "User-Agent": userAgent } } as const;
        const beforeRequest = async () => {
          await options.beforeRequest?.();
          signal.throwIfAborted();
          sent = true;
        };
        let response: Response;
        if (deps.providerRequest) {
          response = await deps.providerRequest("musicbrainz", url, init, {
            mode: "background", requestTimeoutMs: options.timeoutMs, beforeRequest, returnRateLimitedResponse: true, fetch: deps.fetch,
          });
        } else {
          await beforeRequest();
          response = await (deps.fetch ?? fetch)(url, init);
        }
        if (!response.ok) {
          const wait = musicBrainzRetryAfter(response.headers.get("retry-after"));
          await response.body?.cancel();
          if ([429,503].includes(response.status)) {
            try { await r.eval(COOLDOWN, { keys: [keys[2]], arguments: [String(wait * 1000)] }); } catch { throw deferred(); }
          }
          throw new MusicBrainzTracklistError(`http-${response.status}`, response.status === 429 || response.status >= 500, [429,503].includes(response.status) ? wait : 0);
        }
        if (!/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")) { await response.body?.cancel(); throw new MusicBrainzTracklistError("invalid-release-response"); }
        return await boundedJson(response, options.maxMib);
      } catch (error) {
        options.signal.throwIfAborted();
        if (error instanceof ProviderRequestDeferredError) {
          throw new JobError(error.code, "Ожидание доступного лимита MusicBrainz.", { deferSeconds: error.retryAfterSeconds });
        }
        if (error instanceof JobError || error instanceof MusicBrainzTracklistError) throw error;
        if (error instanceof SyntaxError) throw new MusicBrainzTracklistError("invalid-release-response");
        if (error instanceof Error && error.message.startsWith("Слишком большой")) throw new MusicBrainzTracklistError("http-response-too-large");
        throw new MusicBrainzTracklistError(signal.aborted ? "http-timeout" : "http-network", true);
      } finally {
        // Keep the configured quiet interval after completion across all workers.
        await r.eval(sent ? RELEASE : UNLOCK, { keys: keys.slice(0,2), arguments: [owner, String(intervalMs)] }).catch(() => undefined);
      }
    },
  };
}
export const musicBrainzHttp = createMusicBrainzHttp({ providerRequest: fetchProviderRequest, intervalSeconds: async () => {
  const { getCoverProviderRateLimits } = await import("@/db/queries/cover-settings");
  const limits = await getCoverProviderRateLimits();
  return resolveMusicBrainzHttpIntervalSeconds(limits.find(limit => limit.providerCode === "musicbrainz")?.httpIntervalSeconds);
} });
