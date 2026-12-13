import { AsyncLocalStorage } from "node:async_hooks";
import { getJobExecutionContext } from "@/lib/jobs/execution-context";
import { getFixedWindowRateLimitKey } from "@/lib/rate-limits/redis";
import { getRedisClient } from "@/lib/services/redis";
import type { CoverProviderCode } from "./types";

export const MAX_PROVIDER_USAGE_GROUPS = 1000;
export const PROVIDER_USAGE_OVERFLOW = JSON.stringify(["other", null, "other"]);

export type ProviderRequestUsageTarget = { mediaItemId: number; title: string; seasonNumber: number };
const usageTarget = new AsyncLocalStorage<ProviderRequestUsageTarget>();

export function withProviderRequestUsageTarget<T>(target: ProviderRequestUsageTarget, callback: () => T): T {
  return usageTarget.run(target, callback);
}

export type ProviderRequestUsageRow = {
  jobType: string;
  runId: number | null;
  operation: string;
  count: number;
  target?: ProviderRequestUsageTarget;
};
export type ProviderBackgroundUsage = {
  providerCode: CoverProviderCode;
  used: number | null;
  details: ProviderRequestUsageRow[] | null;
};

// Only fixed operation names are stored: never URLs, queries, credentials or external IDs.
export function getProviderRequestOperation(provider: CoverProviderCode, url?: string | URL) {
  if (provider !== "tmdb" || !url) return "HTTP API";
  let path: string;
  try { path = new URL(url).pathname.replace(/^\/3\//, ""); } catch { return "Другие операции TMDB"; }
  if (/^search\//.test(path)) return "Поиск TMDB";
  if (/^tv\/\d+\/season\/\d+\/episode\/\d+/.test(path)) return "Эпизоды TMDB";
  if (/^tv\/\d+\/season\/\d+/.test(path)) return "Сезоны TMDB";
  if (/\/(images|image)$/.test(path)) return "Изображения TMDB";
  if (/^movie\/\d+(\/|$)/.test(path)) return "Фильмы TMDB";
  if (/^tv\/\d+(\/|$)/.test(path)) return "Сериалы TMDB";
  if (/^person\/\d+(\/|$)/.test(path)) return "Персоны TMDB";
  return "Другие операции TMDB";
}

export function getProviderUsageField(provider: CoverProviderCode, url?: string | URL) {
  const context = getJobExecutionContext();
  const field: unknown[] = [context?.type ?? "background", context?.runId ?? null, getProviderRequestOperation(provider, url)];
  const target = usageTarget.getStore();
  if (target) field.push(target);
  return JSON.stringify(field);
}

export function getProviderBackgroundUsageKey(provider: CoverProviderCode, now: Date) {
  return getFixedWindowRateLimitKey({ keyPrefix: "provider-background", subject: provider, window: "day", limit: null, now });
}

const READ_USAGE = `return {redis.call('GET', KEYS[1]) or '0', redis.call('HGETALL', KEYS[2])}`;
type UsageRedis = Pick<NonNullable<Awaited<ReturnType<typeof getRedisClient>>>, "eval">;

export async function getProviderBackgroundUsage(
  providerCode: CoverProviderCode,
  options: { now?: Date; redis?: () => Promise<UsageRedis | null> } = {},
): Promise<ProviderBackgroundUsage> {
  try {
    const redis = await (options.redis ?? getRedisClient)();
    if (!redis) throw new Error("Redis unavailable");
    const key = getProviderBackgroundUsageKey(providerCode, options.now ?? new Date());
    const raw = await redis.eval(READ_USAGE, { keys: [key, `${key}:details`], arguments: [] });
    if (!Array.isArray(raw) || raw.length !== 2 || !Array.isArray(raw[1])) throw new Error("Invalid usage");
    const used = Number(raw[0]);
    if (!Number.isSafeInteger(used) || used < 0 || raw[1].length % 2 !== 0) throw new Error("Invalid counter");
    const details: ProviderRequestUsageRow[] = [];
    for (let i = 0; i < raw[1].length; i += 2) {
      const field: unknown = JSON.parse(String(raw[1][i]));
      const count = Number(raw[1][i + 1]);
      if (!Array.isArray(field) || (field.length !== 3 && field.length !== 4) || typeof field[0] !== "string" || typeof field[2] !== "string"
        || (field[1] !== null && (!Number.isSafeInteger(field[1]) || field[1] <= 0))
        || !Number.isSafeInteger(count) || count < 0) throw new Error("Invalid usage group");
      const target = field[3];
      if (field.length === 4 && (!target || typeof target !== "object" || Array.isArray(target)
        || !Number.isSafeInteger(target.mediaItemId) || target.mediaItemId <= 0
        || typeof target.title !== "string" || !target.title.trim()
        || !Number.isSafeInteger(target.seasonNumber) || target.seasonNumber < 0)) throw new Error("Invalid usage target");
      details.push({ jobType: field[0], runId: field[1], operation: field[2], count,
        ...(target ? { target: { mediaItemId: target.mediaItemId, title: target.title, seasonNumber: target.seasonNumber } } : {}) });
    }
    details.sort((a, b) => b.count - a.count);
    return { providerCode, used, details };
  } catch {
    return { providerCode, used: null, details: null };
  }
}

export function groupProviderRequestUsage(rows: readonly ProviderRequestUsageRow[]) {
  const groups = new Map<string, {
    jobType: string; operation: string; count: number;
    runs: { runId: number | null; count: number; targets: (ProviderRequestUsageTarget & { count: number })[] }[];
  }>();
  for (const row of rows) {
    const key = JSON.stringify([row.jobType, row.operation]);
    const group = groups.get(key) ?? { jobType: row.jobType, operation: row.operation, count: 0, runs: [] };
    group.count += row.count;
    let run = group.runs.find(run => run.runId === row.runId);
    if (!run) {
      run = { runId: row.runId, count: 0, targets: [] };
      group.runs.push(run);
    }
    run.count += row.count;
    if (row.target) {
      const target = run.targets.find(target => target.mediaItemId === row.target!.mediaItemId && target.seasonNumber === row.target!.seasonNumber);
      if (target) target.count += row.count;
      else run.targets.push({ ...row.target, count: row.count });
    }
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}
