import { PROVIDER_QUOTA_ALERTS_PENDING_KEY, providerQuotaAlertSubject, QUOTA_DAY_MS } from "./provider-quota-alert-model";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { CoverProviderRateLimitValue } from "@/db/queries/cover-settings";
import { getJobExecutionContext } from "@/lib/jobs/execution-context";
import { getFixedWindowRateLimitKey, getFixedWindowRetryAfterSeconds } from "@/lib/rate-limits/redis";
import { getRedisClient } from "@/lib/services/redis";
import { getActiveProviderRequestTimeoutMs, withProviderTimeout } from "./providers/shared";
import type { CoverProviderCode } from "./types";
import { getProviderUsageField, MAX_PROVIDER_USAGE_GROUPS, PROVIDER_USAGE_OVERFLOW } from "./provider-request-usage";
import { DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_DAY, DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_SECOND, resolveProviderRequestTimeoutMs } from "./config";

export type ProviderRequestMode = "interactive" | "background";
type DeferredCode = "provider-rate-limit" | "provider-daily-limit" | "rate-limit-unavailable" | "provider-background-paused" | "provider-interactive-priority";

export class ProviderRequestDeferredError extends Error {
  constructor(readonly code: DeferredCode, readonly retryAfterSeconds: number) {
    super(code);
  }
}

export function getProviderRequestMode(): ProviderRequestMode {
  return getJobExecutionContext() ? "background" : "interactive";
}

// A lease covers waiting for an upstream slot and the HTTP request. Redis time keeps
// admission consistent across app/worker hosts; crashed callers expire automatically.
export const PROVIDER_PRIORITY_LUA = `
local function hasInteractiveRequests(key)
  local time = redis.call('TIME')
  local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
  return redis.call('ZCARD', key) > 0
end
`;
export const providerPriorityKey = (provider: string) => `provider-interactive:${provider}:active:v1`;
const REGISTER_INTERACTIVE = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
redis.call('ZADD', KEYS[1], now + tonumber(ARGV[2]), ARGV[1])
if redis.call('PTTL', KEYS[1]) < tonumber(ARGV[2]) then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return 1`;
const RELEASE_INTERACTIVE = `return redis.call('ZREM', KEYS[1], ARGV[1])`;
const CHECK_PRIORITY = `${PROVIDER_PRIORITY_LUA} return hasInteractiveRequests(KEYS[1]) and 1 or 0`;
const priorityContext = new AsyncLocalStorage<{ provider: string; mode: ProviderRequestMode; signal: AbortSignal }>();

/** Register interactive demand before provider-specific gates, not just before fetch. */
export async function withProviderRequestPriority<T>(
  provider: string,
  mode: ProviderRequestMode,
  signal: AbortSignal | null | undefined,
  work: (signal: AbortSignal) => Promise<T>,
  redisFactory?: () => Promise<BudgetRedis | null>,
  requestTimeoutMs?: number,
): Promise<T> {
  const parent = priorityContext.getStore();
  if (parent?.provider === provider && parent.mode === mode) return work(parent.signal);
  const timeoutMs = resolveProviderRequestTimeoutMs(requestTimeoutMs ?? getActiveProviderRequestTimeoutMs());
  const activeSignal = withProviderTimeout(timeoutMs, signal);
  activeSignal.throwIfAborted();
  let redis: BudgetRedis;
  try {
    const client = await (redisFactory ?? budgetRedis.getStore() ?? getRedisClient)();
    if (!client) throw new Error("Redis unavailable");
    redis = client;
  } catch { throw new ProviderRequestDeferredError("rate-limit-unavailable", 60); }
  activeSignal.throwIfAborted();
  const key = providerPriorityKey(provider);
  const owner = randomUUID();
  let registered = false;
  const release = () => redis.eval(RELEASE_INTERACTIVE, { keys: [key], arguments: [owner] }).catch(() => undefined);
  const onAbort = () => { void release(); };
  try {
    try {
      if (mode === "interactive") {
        const result = await redis.eval(REGISTER_INTERACTIVE, { keys: [key], arguments: [owner, String(timeoutMs + 1000)] });
        if (result !== 1) throw new Error("Invalid priority registration");
        registered = true;
        activeSignal.addEventListener("abort", onAbort, { once: true });
      } else {
        const result = await redis.eval(CHECK_PRIORITY, { keys: [key], arguments: [] });
        if (result !== 0 && result !== 1) throw new Error("Invalid priority state");
        if (result === 1) throw new ProviderRequestDeferredError("provider-interactive-priority", 1);
      }
    } catch (error) {
      if (error instanceof ProviderRequestDeferredError) throw error;
      throw new ProviderRequestDeferredError("rate-limit-unavailable", 60);
    }
    activeSignal.throwIfAborted();
    return await priorityContext.run({ provider, mode, signal: activeSignal }, () => work(activeSignal));
  } finally {
    activeSignal.removeEventListener("abort", onAbort);
    if (registered) await release();
  }
}

const ADMIT = `${PROVIDER_PRIORITY_LUA}
if ARGV[7] == 'background' and hasInteractiveRequests(KEYS[5]) then return {4, 1000} end
local cooldown = redis.call('PTTL', KEYS[1])
if cooldown > 0 then return {1, cooldown} end
local dayLimit = tonumber(ARGV[1])
local secondLimit = tonumber(ARGV[2])
local dayTtl = tonumber(ARGV[3])
local function captureQuota(used)
  if redis.call('HSETNX', KEYS[7], ARGV[1], '1') == 1 then
    redis.call('EXPIRE', KEYS[7], dayTtl)
    local alert = cjson.decode(ARGV[8])
    alert.used = used
    redis.call('HSETNX', KEYS[6], ARGV[9], cjson.encode(alert))
  end
end
if dayLimit == 0 or secondLimit == 0 then return {3, 300000} end
local dayUsed = tonumber(redis.call('GET', KEYS[2]) or '0')
if dayLimit > 0 and dayUsed >= dayLimit then
  captureQuota(dayUsed)
  return {2, dayTtl * 1000}
end
if secondLimit > 0 then
  local time = redis.call('TIME')
  local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
  redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', now - 1000)
  if redis.call('ZCARD', KEYS[3]) >= secondLimit then
    local oldest = redis.call('ZRANGE', KEYS[3], 0, 0, 'WITHSCORES')
    return {1, tonumber(oldest[2]) + 1000 - now}
  end
  redis.call('ZADD', KEYS[3], now, ARGV[4])
  redis.call('PEXPIRE', KEYS[3], 1000)
end
if dayLimit > 0 then
  local used = redis.call('INCR', KEYS[2])
  redis.call('EXPIRE', KEYS[2], dayTtl)
  if used >= dayLimit then captureQuota(used) end
end
if ARGV[5] ~= '' and dayLimit > 0 then
  local field = ARGV[5]
  if redis.call('HEXISTS', KEYS[4], field) == 0 and redis.call('HLEN', KEYS[4]) >= ${MAX_PROVIDER_USAGE_GROUPS} then
    field = ARGV[6]
  end
  redis.call('HINCRBY', KEYS[4], field, 1)
  redis.call('EXPIRE', KEYS[4], dayTtl)
end
return {0, 0}
`;

const EXTEND_COOLDOWN = `
if redis.call('PTTL', KEYS[1]) < tonumber(ARGV[1]) then
  redis.call('SET', KEYS[1], '1', 'PX', ARGV[1])
end
return redis.call('PTTL', KEYS[1])
`;

function retryAfter(response: Response) {
  const value = response.headers.get("retry-after")?.trim();
  const seconds = value && /^\d+$/.test(value) ? Number(value)
    : value ? Math.ceil((Date.parse(value) - Date.now()) / 1000) : NaN;
  return Number.isSafeInteger(seconds) && seconds >= 0 ? Math.max(1, seconds) : 60;
}

type BudgetRedis = Pick<NonNullable<Awaited<ReturnType<typeof getRedisClient>>>, "eval">;
type ProviderBudgetOptions = {
  mode: ProviderRequestMode;
  limits?: readonly CoverProviderRateLimitValue[];
  chargeInteractive?: boolean;
  redis?: () => Promise<BudgetRedis | null>;
  interactiveDailyLimit?: number | null;
  requestUrl?: string | URL;
  requestTimeoutMs?: number;
};

const budgetRedis = new AsyncLocalStorage<() => Promise<BudgetRedis | null>>();

export function withProviderBudgetRedis<T>(redis: () => Promise<BudgetRedis | null>, work: () => T): T {
  return budgetRedis.run(redis, work);
}

export async function admitProviderRequest(provider: CoverProviderCode, options: ProviderBudgetOptions) {
  const { mode, chargeInteractive = true } = options;
  const background = mode === "background";
  const cooldownKey = `provider-cooldown:${provider}`;
  let redis: BudgetRedis | null;
  let admission: number[];
  try {
    redis = await (options.redis ?? budgetRedis.getStore() ?? getRedisClient)();
    if (!redis) throw new Error("Redis unavailable");
    const limit = background || (chargeInteractive && options.interactiveDailyLimit === undefined)
      ? (options.limits ?? await (await import("@/db/queries/cover-settings")).getCoverProviderRateLimits())
        .find((entry) => entry.providerCode === provider)
      : undefined;
    const dayLimit = background ? limit?.backgroundRequestsPerDay ?? DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_DAY
      : options.interactiveDailyLimit ?? limit?.searchesPerDay ?? -1;
    const secondLimit = background ? limit?.backgroundRequestsPerSecond ?? DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_SECOND : -1;
    const now = new Date();
    const dayKey = getFixedWindowRateLimitKey({
      keyPrefix: background ? "provider-background" : "cover-search:provider",
      subject: provider, window: "day", limit: dayLimit, now,
    });
    const quotaAlert = { providerCode: provider, mode, limit: dayLimit, used: dayLimit,
      windowStart: Math.floor(now.getTime() / QUOTA_DAY_MS) * QUOTA_DAY_MS };
    admission = await redis.eval(ADMIT, {
      keys: [cooldownKey, dayKey, `provider-background:${provider}:second`, `${dayKey}:details`, providerPriorityKey(provider), PROVIDER_QUOTA_ALERTS_PENDING_KEY, `${dayKey}:quota-alerts`],
      arguments: [String(dayLimit), String(secondLimit), String(getFixedWindowRetryAfterSeconds({ now, window: "day" })), randomUUID(), background ? getProviderUsageField(provider, options.requestUrl) : "", PROVIDER_USAGE_OVERFLOW, mode, JSON.stringify(quotaAlert), providerQuotaAlertSubject(quotaAlert)],
    }) as number[];
  } catch {
    throw new ProviderRequestDeferredError("rate-limit-unavailable", 60);
  }
  if (!Array.isArray(admission) || admission.length !== 2 || admission.some((item) => !Number.isFinite(Number(item)))) {
    throw new ProviderRequestDeferredError("rate-limit-unavailable", 60);
  }
  const [status, delayMs] = admission.map(Number);
  if (status !== 0) {
    throw new ProviderRequestDeferredError(
      status === 4 ? "provider-interactive-priority" : status === 3 ? "provider-background-paused" : status === 2 ? "provider-daily-limit" : "provider-rate-limit",
      Math.max(1, Math.ceil(delayMs / 1000)),
    );
  }
  return { redis, cooldownKey };
}

export async function fetchProviderRequest(
  provider: CoverProviderCode,
  url: string | URL,
  init: RequestInit,
  options: ProviderBudgetOptions & {
    fetch?: typeof fetch;
    beforeRequest?: () => Promise<void>;
    returnRateLimitedResponse?: boolean;
  },
): Promise<Response> {
  return withProviderRequestPriority(provider, options.mode, init.signal, async signal => {
    init = { ...init, signal };
    signal.throwIfAborted();
    const { redis, cooldownKey } = await admitProviderRequest(provider, { ...options, requestUrl: url });
    init.signal?.throwIfAborted();
    await options.beforeRequest?.();
    init.signal?.throwIfAborted();
    const response = await (options.fetch ?? fetch)(url, init);
    if (response.status !== 429) return response;
    const seconds = retryAfter(response);
    const remainingMs = await redis.eval(EXTEND_COOLDOWN, {
      keys: [cooldownKey], arguments: [String(seconds * 1000)],
    }).catch(() => 0);
    if (options.returnRateLimitedResponse) return response;
    await response.body?.cancel();
    throw new ProviderRequestDeferredError("provider-rate-limit", Math.max(seconds, Math.ceil(Number(remainingMs) / 1000)));
  }, options.redis, options.requestTimeoutMs);
}

const PROVIDERS_BY_HOST: Readonly<Record<string, CoverProviderCode>> = {
  "api.themoviedb.org": "tmdb",
  "api.comicvine.gamespot.com": "comic-vine",
  "comicvine.gamespot.com": "comic-vine",
  "api.jikan.moe": "jikan",
  "graphql.anilist.co": "anilist",
  "www.googleapis.com": "google-books",
  "openlibrary.org": "open-library",
  "webservice.fanart.tv": "fanart-tv",
  "api.fantlab.ru": "fantlab",
  "fantlab.ru": "fantlab",
  "apis.roblox.com": "roblox",
  "games.roblox.com": "roblox",
  "thumbnails.roblox.com": "roblox",
  "boardgamegeek.com": "bgg",
  "www.mangaupdates.com": "mangaupdates",
  "api.mangaupdates.com": "mangaupdates",
  "musicbrainz.org": "musicbrainz",
};

export function fetchCatalogRequest(url: URL, init: RequestInit) {
  const provider = PROVIDERS_BY_HOST[url.hostname];
  return provider
    ? fetchProviderRequest(provider, url, init, { mode: getProviderRequestMode(), chargeInteractive: false })
    : ["shikimori.io", "shikimori.one", "shikimori.me"].includes(url.hostname)
      ? withProviderRequestPriority("shikimori", getProviderRequestMode(), init.signal, signal => fetch(url, { ...init, signal }))
      : fetch(url, init);
}
