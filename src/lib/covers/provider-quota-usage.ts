import "server-only";
import { getCoverProviderRateLimits, type CoverProviderRateLimitValue } from "@/db/queries/cover-settings";
import { getRedisClient } from "@/lib/services/redis";
import { getFixedWindowRateLimitKey } from "@/lib/rate-limits/redis";
import { buildProviderDailyQuotaStates } from "./provider-quota-state";

/** One bounded MGET, without loading background usage detail hashes. */
export async function getProviderDailyQuotaStates(limits?: readonly CoverProviderRateLimitValue[]) {
  const rows = limits ?? await getCoverProviderRateLimits();
  const now = new Date();
  const keys = rows.flatMap(row => ["cover-search:provider", "provider-background"].map(keyPrefix => getFixedWindowRateLimitKey({
    keyPrefix, subject: row.providerCode, window: "day", limit: null, now,
  })));
  let values: (string | null)[] | null = null;
  try {
    const redis = await getRedisClient();
    if (redis && keys.length) values = await redis.mGet(keys);
  } catch { /* Unknown usage must never be shown as an exhausted quota. */ }
  const used = (index: number) => {
    if (!values) return null;
    if (values[index] === null) return 0;
    const count = Number(values[index]);
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
  };
  return buildProviderDailyQuotaStates(rows,
    rows.map((row, i) => ({ providerCode: row.providerCode, used: used(i * 2) })),
    rows.map((row, i) => ({ providerCode: row.providerCode, used: used(i * 2 + 1) })),
  );
}
