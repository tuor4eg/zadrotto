import {
  getCoverProviderRateLimits,
  getCoverSettings,
} from "@/db/queries/cover-settings";
import { getProviderCoverSearchRateLimitUsage } from "@/lib/covers/rate-limits";
import { getFixedWindowRateLimitUsage } from "@/lib/rate-limits/redis";
import { ProviderLimitsForm } from "../provider-limits-form";

export default async function AdminSettingsProviderLimitsPage() {
  const [settings, providerRateLimits] = await Promise.all([
    getCoverSettings(),
    getCoverProviderRateLimits(),
  ]);
  const [manualUsage, backgroundUsage] = await Promise.all([
    getProviderCoverSearchRateLimitUsage(providerRateLimits),
    Promise.all(providerRateLimits.map(async ({ providerCode, backgroundRequestsPerDay }) => {
      const result = await getFixedWindowRateLimitUsage({
        keyPrefix: "provider-background",
        subject: providerCode,
        window: "day",
        limit: backgroundRequestsPerDay,
      });
      return { providerCode, used: result.ok ? result.used : null };
    })),
  ]);

  return (
    <section>
      <ProviderLimitsForm
        providerRateLimits={providerRateLimits}
        manualUsage={manualUsage}
        backgroundUsage={backgroundUsage}
        settings={settings}
      />
    </section>
  );
}
