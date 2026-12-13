import { buildProviderDailyQuotaStates } from "@/lib/covers/provider-quota-state";
import Link from "next/link";
import { cn } from "@/lib/common/utils";
import { ProviderUsage } from "../provider-usage";
import {
  getCoverProviderRateLimits,
  getCoverSettings,
} from "@/db/queries/cover-settings";
import { getProviderCoverSearchRateLimitUsage } from "@/lib/covers/rate-limits";
import { getProviderBackgroundUsage } from "@/lib/covers/provider-request-usage";
import { ProviderLimitsForm } from "../provider-limits-form";

export default async function AdminSettingsProviderLimitsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab === "usage" ? "usage" : "settings";
  const [settings, providerRateLimits] = await Promise.all([
    getCoverSettings(),
    getCoverProviderRateLimits(),
  ]);
  const [manualUsage, backgroundUsage] = await Promise.all([
    getProviderCoverSearchRateLimitUsage(providerRateLimits),
    Promise.all(providerRateLimits.map(({ providerCode }) => getProviderBackgroundUsage(providerCode))),
  ]);

  const dailyQuotas = buildProviderDailyQuotaStates(providerRateLimits, manualUsage, backgroundUsage);

  return (
    <section className="grid gap-4">
      <nav aria-label="Разделы лимитов" className="flex gap-2 rounded-md border border-stone-200 bg-white p-2">
        {[{ id: "settings", label: "Настройки", href: "/admin/tools/providers/limits" }, { id: "usage", label: "Расход", href: "/admin/tools/providers/limits?tab=usage" }].map(item => <Link
          key={item.id} href={item.href} aria-current={tab === item.id ? "page" : undefined}
          className={cn("rounded-sm px-3 py-2 text-sm font-medium transition-colors", tab === item.id ? "bg-stone-950 text-white" : "text-stone-600 hover:bg-stone-100 hover:text-stone-950")}
        >{item.label}</Link>)}
      </nav>
      {tab === "usage" ? <ProviderUsage usage={backgroundUsage} dailyQuotas={dailyQuotas} /> : <ProviderLimitsForm
        providerRateLimits={providerRateLimits}
        dailyQuotas={dailyQuotas}
        manualUsage={manualUsage}
        backgroundUsage={backgroundUsage.map(({ providerCode, used }) => ({ providerCode, used }))}
        settings={settings}
      />}
    </section>
  );
}
