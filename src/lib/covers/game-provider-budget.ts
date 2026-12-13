import { randomUUID } from "node:crypto";
import { getRedisClient } from "@/lib/services/redis";
import { fetchProviderRequest, getProviderRequestMode, ProviderRequestDeferredError, withProviderRequestPriority, providerPriorityKey, PROVIDER_PRIORITY_LUA } from "./provider-request-budget";

export { ProviderRequestDeferredError as GameProviderDeferredError };

// Both request modes share these upstream safety limits.
const ADMIT = `${PROVIDER_PRIORITY_LUA}
if ARGV[6] == 'background' and hasInteractiveRequests(KEYS[3]) then return {2,1000} end
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', ARGV[1])
if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[4]) then return {1,1000} end
if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[3]) then return {1,redis.call('PTTL',KEYS[1])} end
redis.call('INCR', KEYS[1]); if redis.call('PTTL',KEYS[1]) < 0 then redis.call('PEXPIRE',KEYS[1],1000) end
redis.call('ZADD',KEYS[2],tonumber(ARGV[1])+tonumber(ARGV[5]),ARGV[2]); redis.call('PEXPIRE',KEYS[2],ARGV[5])
return {0,0}`;

type BudgetRedis = Pick<NonNullable<Awaited<ReturnType<typeof getRedisClient>>>, "eval" | "zRem">;
export type GameProviderBudgetDependencies = {
  redis?: () => Promise<BudgetRedis | null>;
  limits?: Parameters<typeof fetchProviderRequest>[3]["limits"];
  fetch?: typeof fetch;
};

export function createGameProviderFetch(dependencies: GameProviderBudgetDependencies = {}) {
  return async function fetchGameProvider(provider: "igdb" | "rawg", url: string | URL, init: RequestInit = {}, backfill?: boolean) {
    const mode = backfill === undefined ? getProviderRequestMode() : backfill ? "background" : "interactive";
    return withProviderRequestPriority(provider, mode, init.signal, async signal => {
      init = { ...init, signal };
      signal.throwIfAborted();
      const redis = await (dependencies.redis ?? getRedisClient)().catch(() => null);
      if (!redis) throw new ProviderRequestDeferredError("rate-limit-unavailable", 60);
      init.signal?.throwIfAborted();
      const prefix = `game-provider:${provider}`;
      const owner = randomUUID();
      const concurrencyKey = `${prefix}:active`;
      let result: unknown;
      try {
        result = await redis.eval(ADMIT, {
          keys: [`${prefix}:second`, concurrencyKey, providerPriorityKey(provider)],
          arguments: [String(Date.now()), owner, provider === "igdb" ? "3" : "1", provider === "igdb" ? "2" : "1", "120000", mode],
        });
      } catch {
        throw new ProviderRequestDeferredError("rate-limit-unavailable", 60);
      }
      if (!Array.isArray(result) || result.length !== 2 || result.some((item) => !Number.isFinite(Number(item)))) {
        throw new ProviderRequestDeferredError("rate-limit-unavailable", 60);
      }
      const [status, delayMs] = result.map(Number);
      if (status !== 0) throw new ProviderRequestDeferredError(status === 2 ? "provider-interactive-priority" : "provider-rate-limit", Math.max(1, Math.ceil(delayMs / 1000)));
      try {
        const response = await fetchProviderRequest(provider, url, { ...init, signal: init.signal ?? AbortSignal.timeout(30000) }, {
          mode,
          redis: dependencies.redis,
          fetch: dependencies.fetch,
          limits: dependencies.limits,
        });
        // Hold the distributed slot until the complete response has been received.
        const body = await response.arrayBuffer();
        return new Response([204, 205, 304].includes(response.status) ? null : body, {
          status: response.status, statusText: response.statusText, headers: response.headers,
        });
      } finally {
        await redis.zRem(concurrencyKey, owner).catch(() => {});
      }
    }, dependencies.redis);
  };
}

export const fetchGameProvider = createGameProviderFetch();
