import type { CoverProviderRateLimitValue } from "@/db/queries/cover-settings";
import type { CoverProviderCode } from "./types";

export type ProviderDailyQuota = { limit: number; used: number | null; exhausted: boolean };
export type ProviderDailyQuotaState = {
  providerCode: CoverProviderCode;
  manual: ProviderDailyQuota;
  background: ProviderDailyQuota;
};

export function isProviderDailyQuotaExhausted(limit: number, used: number | null) {
  return limit > 0 && used !== null && used >= limit;
}

export function buildProviderDailyQuotaStates(
  limits: readonly CoverProviderRateLimitValue[],
  manualUsage: readonly { providerCode: CoverProviderCode; used: number | null }[],
  backgroundUsage: readonly { providerCode: CoverProviderCode; used: number | null }[],
): ProviderDailyQuotaState[] {
  const manual = new Map(manualUsage.map(row => [row.providerCode, row.used]));
  const background = new Map(backgroundUsage.map(row => [row.providerCode, row.used]));
  const quota = (limit: number, used: number | null): ProviderDailyQuota => ({ limit, used, exhausted: isProviderDailyQuotaExhausted(limit, used) });
  return limits.map(row => ({
    providerCode: row.providerCode,
    manual: quota(row.searchesPerDay, manual.get(row.providerCode) ?? null),
    background: quota(row.backgroundRequestsPerDay, background.get(row.providerCode) ?? null),
  }));
}
