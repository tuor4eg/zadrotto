import { buildPublicPageMetadata } from "@/lib/seo/metadata";
import { ArchivePageHeading } from "@/components/archive/archive-page-heading";
import Image from "next/image"

import { AuthorAchievementHeroStats } from "@/components/achievements/author-achievement-hero-stats"
import { AuthorAchievementsCatalog } from "@/components/achievements/author-achievements-catalog"
import { FeaturedAchievementShowcase } from "@/components/achievements/featured-achievement-showcase"
import { PublicSiteHeader } from "@/components/archive/public-site-header"
import { DemoAchievementsPage } from "@/components/user-state/demo-achievements-page"
import { getAchievementSettings } from "@/db/queries/achievement-settings"
import { getAchievementShowcase } from "@/db/queries/achievements"
import { getAchievementShowcaseStats } from "@/lib/achievements/showcase"
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header"

export const metadata = buildPublicPageMetadata("/achievements", "Ачивки", "Достижения в Гикотеке: знакомься с произведениями, пополняй архив и открывай новые ачивки.");

export const dynamic = "force-dynamic"

export default async function AchievementsPage() {
  const headerState = await getPublicSiteHeaderState()
  const author = headerState.author

  if (!author) {
    return <DemoAchievementsPage headerProps={headerState.headerProps} />
  }

  const [items, settings] = await Promise.all([
    getAchievementShowcase(author.id),
    getAchievementSettings(),
  ])
  const stats = getAchievementShowcaseStats(items)

  return (
    <main className="archive-page flex min-h-0 flex-1 flex-col px-3 pb-3 pt-3 text-stone-950 sm:px-5 sm:pb-5 lg:px-7 lg:pb-7">
      <div className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-3">
        <PublicSiteHeader {...headerState.headerProps} />
        <div className="contents media-carrier-font-pc-steam [&_*]:[font-family:inherit]">
        <section
          className="archive-paper archive-panel overflow-hidden p-4 pb-3 sm:p-6 sm:pb-4" data-seasonal-surface="achievements"
          aria-labelledby="achievements-hero-title"
        >
          <Image
            src="/mascot/deadz_achieves.webp"
            alt=""
            fill
            sizes="(max-width: 639px) 100vw, 1px"
            className="object-cover object-right sm:hidden"
            style={{ opacity: 0.25 }}
          />
          <div
            aria-hidden="true"
            className="hidden sm:block"
            style={{
              aspectRatio: "900 / 409",
              backgroundImage: "url('/mascot/deadz_achieves.webp')",
              backgroundPosition: "right center",
              backgroundRepeat: "no-repeat",
              backgroundSize: "auto 100%",
              height: "100%",
              maskImage: "linear-gradient(to right, transparent, black 18%)",
              pointerEvents: "none",
              position: "absolute",
              right: 0,
              top: 0,
              WebkitMaskImage: "linear-gradient(to right, transparent, black 18%)",
              zIndex: 0,
            }}
          />
          <div className="relative z-10">
          <ArchivePageHeading id="achievements-hero-title" title="Твои ачивки" description="Маленькие победы. Большая история" />
          <AuthorAchievementHeroStats
            completedCount={stats.completedCount}
            earnedCount={stats.earnedCount}
            inProgressCount={stats.inProgressCount}
          />
          </div>
        </section>
        <FeaturedAchievementShowcase
          defaultShowcaseBackgroundImageUrl={settings.defaultShowcaseBackgroundImageUrl}
          items={items}
        />
        <AuthorAchievementsCatalog items={items} />
        </div>
      </div>
    </main>
  )
}
