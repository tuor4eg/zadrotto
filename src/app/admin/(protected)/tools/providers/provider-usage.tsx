import { cn } from "@/lib/common/utils";
import type { ProviderDailyQuotaState } from "@/lib/covers/provider-quota-state";
import { ProviderQuotaBadges } from "./provider-quota-badges";
import Link from "next/link";
import { COVER_PROVIDER_LABELS } from "@/lib/covers/provider-settings";
import { groupProviderRequestUsage, type ProviderBackgroundUsage } from "@/lib/covers/provider-request-usage";

export function ProviderUsage({ usage, dailyQuotas }: { usage: readonly ProviderBackgroundUsage[]; dailyQuotas: readonly ProviderDailyQuotaState[] }) {
  const quotaByProvider = new Map(dailyQuotas.map((quota) => [quota.providerCode, quota]));
  return <div className="grid gap-4">
    <p className="text-sm text-stone-500">Фоновый расход за текущие сутки UTC. Считаются допущенные попытки, включая ошибки и повторы. Запуски сгруппированы по задаче и операции.</p>
    {usage.map(provider => {
      const quota = quotaByProvider.get(provider.providerCode);
      const groups = groupProviderRequestUsage(provider.details ?? []);
      const untracked = Math.max(0, (provider.used ?? 0) - groups.reduce((sum, group) => sum + group.count, 0));
      return <section key={provider.providerCode} className={cn("grid min-w-0 gap-3 rounded-md border border-stone-200 bg-white p-3", (quota?.manual.exhausted || quota?.background.exhausted) && "border-red-200 bg-red-50/50")}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-stone-700">{COVER_PROVIDER_LABELS[provider.providerCode]}</h2>
          <span className={cn("text-sm tabular-nums text-stone-600", quota?.background.exhausted && "text-red-700")}>{provider.used === null ? "Расход недоступен" : `Всего: ${provider.used}${quota ? ` из ${quota.background.limit}` : ""}`}</span>
        </div>
        <ProviderQuotaBadges quota={quota} />
        <p className={cn("text-xs text-stone-500", quota?.manual.exhausted && "text-red-700")}>Ручной расход за сутки: {quota?.manual.used == null ? "недоступен" : `${quota.manual.used} из ${quota.manual.limit}`}</p>
        {provider.details === null ? <p className="text-xs text-stone-500">Детализация недоступна.</p> : null}
        {provider.used === 0 ? <p className="text-xs text-stone-500">Фоновых запросов пока нет.</p> : null}
        {untracked > 0 ? <p className="text-xs text-stone-500">Без детализации: {untracked}. Запросы до включения учёта или через транспорт без детализации.</p> : null}
        <div className="grid min-w-0 divide-y divide-stone-100">
          {groups.map(group => <details key={JSON.stringify([group.jobType, group.operation])} className="min-w-0 py-2 text-xs text-stone-600">
            <summary className="cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-600">
              <span className="ml-1 inline-flex max-w-full flex-wrap items-baseline gap-x-3 gap-y-1 align-top">
                <span className="break-all font-medium">{group.jobType === "other" ? "Другие операции (предел детализации)" : group.jobType === "background" ? "Без контекста задачи" : group.jobType}</span>
                {group.jobType !== "other" ? <span>{group.operation}</span> : null}
                <span className="font-semibold tabular-nums">Запросов: {group.count}</span>
                {group.jobType !== "other" ? <span className="text-stone-400">Запусков: {group.runs.filter(run => run.runId !== null).length}</span> : null}
              </span>
            </summary>
            <div className="mt-2 grid gap-2 pl-4">
              {group.jobType !== "background" && group.jobType !== "other" ? <Link className="w-fit underline underline-offset-2" href={`/admin/tools/jobs/journal?type=${encodeURIComponent(group.jobType)}`}>Открыть журнал задачи</Link> : null}
              <ul className="grid max-h-48 gap-1 overflow-y-auto overscroll-contain pr-2">
                {group.runs.map(run => <li key={run.runId ?? "none"} className="grid min-w-0 gap-1">
                  <div className="flex justify-between gap-3">
                    <span>{run.runId === null ? "Без номера запуска" : `Запуск #${run.runId}`}</span>
                    <span className="tabular-nums">{run.count}</span>
                  </div>
                  {run.targets.length ? <ul className="grid gap-1 pl-3 text-stone-500">
                    {run.targets.map(target => <li key={`${target.mediaItemId}:${target.seasonNumber}`} className="flex justify-between gap-3">
                      <span className="min-w-0 break-words">{target.title} · Сезон {target.seasonNumber}</span>
                      <span className="tabular-nums">{target.count}</span>
                    </li>)}
                    {run.count > run.targets.reduce((sum, target) => sum + target.count, 0) ? <li className="flex justify-between gap-3">
                      <span>Без привязки к сезону</span>
                      <span className="tabular-nums">{run.count - run.targets.reduce((sum, target) => sum + target.count, 0)}</span>
                    </li> : null}
                  </ul> : null}
                </li>)}
              </ul>
            </div>
          </details>)}
        </div>
      </section>;
    })}
  </div>;
}
