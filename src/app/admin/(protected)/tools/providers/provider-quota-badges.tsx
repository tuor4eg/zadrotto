import type { ProviderDailyQuotaState } from "@/lib/covers/provider-quota-state";

export function ProviderQuotaBadges({ quota }: { quota?: ProviderDailyQuotaState }) {
  if (!quota?.manual.exhausted && !quota?.background.exhausted) return null;

  return <div className="flex flex-wrap gap-1.5">
    {quota.manual.exhausted ? <span className="rounded border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700">Ручная квота исчерпана</span> : null}
    {quota.background.exhausted ? <span className="rounded border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700">Фоновая квота исчерпана</span> : null}
  </div>;
}
