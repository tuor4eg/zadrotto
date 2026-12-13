import { SeasonalSkinManager } from "@/components/seasonal-skins/seasonal-skin-manager";
import { AnalyticsConfigProvider } from "@/components/archive/analytics-config-provider";
import type { Metadata, Viewport } from "next";
import { Suspense } from "react";

import { RouteTransitionProgress } from "@/components/ui/route-transition-progress";
import { AchievementToastHost } from "@/components/achievements/achievement-toast-host";
import { NotificationInboxProvider } from "@/components/notifications/notification-inbox";
import { ToastSettingsProvider } from "@/components/ui/toast-settings-provider";
import { ExternalInterfaceLayer } from "@/components/external-interface/external-interface-layer";
import { PageAvailabilityProvider } from "@/components/external-interface/page-availability";
import { PublicSiteFooterLayer } from "@/components/archive/public-site-footer-layer";
import { AnalyticsConsentLayer } from "@/components/archive/analytics-consent-layer";
import { PersonalDataConsentGate } from "@/components/auth/personal-data-consent-gate";
import { getSiteOrigin } from "@/lib/site-url";
import { SITE_DESCRIPTION } from "@/lib/seo/metadata";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: getSiteOrigin(),
  title: { default: "Гикотека", template: "%s — Гикотека" },
  description: SITE_DESCRIPTION,
  openGraph: { type: "website", siteName: "Гикотека", locale: "ru_RU", title: "Гикотека", description: SITE_DESCRIPTION },
  twitter: { card: "summary", title: "Гикотека", description: SITE_DESCRIPTION },
};

export const viewport: Viewport = {
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" className="h-full antialiased">
      <body className="min-h-dvh flex flex-col">
        <AnalyticsConfigProvider>
          <ToastSettingsProvider>
            <PageAvailabilityProvider>
              <NotificationInboxProvider>
                <ExternalInterfaceLayer>
                  {children}
                  <PublicSiteFooterLayer />
                  <SeasonalSkinManager />
                  <AnalyticsConsentLayer />
                  <Suspense fallback={null}>
                    <PersonalDataConsentGate />
                  </Suspense>
                  <Suspense fallback={null}>
                    <AchievementToastHost />
                  </Suspense>
                  <Suspense fallback={null}>
                    <RouteTransitionProgress />
                  </Suspense>
                </ExternalInterfaceLayer>
              </NotificationInboxProvider>
            </PageAvailabilityProvider>
          </ToastSettingsProvider>
        </AnalyticsConfigProvider>
      </body>
    </html>
  );
}
