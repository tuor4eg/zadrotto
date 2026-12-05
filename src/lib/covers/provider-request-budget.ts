import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { CoverProviderRateLimitValue } from "@/db/queries/cover-settings";
import { getJobExecutionContext } from "@/lib/jobs/execution-context";
import { getFixedWindowRateLimitKey, getFixedWindowRetryAfterSeconds } from "@/lib/rate-limits/redis";
import { getRedisClient } from "@/lib/services/redis";
import type { CoverProviderCode } from "./types";
import { DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_DAY, DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_SECOND } from "./config";

export type ProviderRequestMode = "interactive" | "background";
type DeferredCode = "provider-rate-limit" | "provider-daily-limit" | "rate-limit-unavailable" | "provider-background-paused";

export class ProviderRequestDeferredError extends Error {
  constructor(readonly code: DeferredCode, readonly retryAfterSeconds: number) {
    super(code);
  }
}

export function getProviderRequestMode(): ProviderRequestMode {
  return getJobExecutionContext() ? "background" : "interactive";
}

const ADMIT = `
local cooldown = redis.call('PTTL', KEYS[1])
if cooldown > 0 then return {1, cooldown} end
local dayLimit = tonumber(ARGV[1])
local secondLimit = tonumber(ARGV[2])
local dayTtl = tonumber(ARGV[3])
if dayLimit == 0 or secondLimit == 0 then return {3, 300000} end
if dayLimit > 0 and tonumber(redis.call('GET', KEYS[2]) or '0') >= dayLimit then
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
  redis.call('INCR', KEYS[2])
  redis.call('EXPIRE', KEYS[2], dayTtl)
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
    admission = await redis.eval(ADMIT, {
      keys: [cooldownKey, dayKey, `provider-background:${provider}:second`],
      arguments: [String(dayLimit), String(secondLimit), String(getFixedWindowRetryAfterSeconds({ now, window: "day" })), randomUUID()],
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
      status === 3 ? "provider-background-paused" : status === 2 ? "provider-daily-limit" : "provider-rate-limit",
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
  init.signal?.throwIfAborted();
  const { redis, cooldownKey } = await admitProviderRequest(provider, options);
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
};

export function fetchCatalogRequest(url: URL, init: RequestInit) {
  const provider = PROVIDERS_BY_HOST[url.hostname];
  return provider
    ? fetchProviderRequest(provider, url, init, { mode: getProviderRequestMode(), chargeInteractive: false })
    : fetch(url, init);
}
