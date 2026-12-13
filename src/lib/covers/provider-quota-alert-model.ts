import { isCoverProviderCode, type CoverProviderCode } from "./types";

export const PROVIDER_QUOTA_ALERTS_PENDING_KEY = "provider-quota-alerts:pending:v1";
export type ProviderDailyQuotaExhaustion = {
  providerCode: CoverProviderCode;
  mode: "interactive" | "background";
  windowStart: number;
  limit: number;
  used: number;
};
export const QUOTA_DAY_MS = 86400000;
export function providerQuotaAlertSubject(input: Omit<ProviderDailyQuotaExhaustion, "used">) {
  return `${input.providerCode}:${input.mode}:${input.windowStart}:${input.limit}`;
}
export function parseProviderQuotaAlert(raw: string): ProviderDailyQuotaExhaustion | null {
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)
      || typeof value.providerCode !== "string" || !isCoverProviderCode(value.providerCode)
      || !["interactive", "background"].includes(value.mode)
      || !Number.isSafeInteger(value.windowStart) || value.windowStart < 0 || value.windowStart % QUOTA_DAY_MS !== 0 || !Number.isFinite(new Date(value.windowStart).getTime())
      || !Number.isSafeInteger(value.limit) || value.limit <= 0 || value.limit > 100000
      || !Number.isSafeInteger(value.used) || value.used < value.limit) return null;
    return { providerCode: value.providerCode, mode: value.mode, windowStart: value.windowStart, limit: value.limit, used: value.used };
  } catch { return null; }
}
