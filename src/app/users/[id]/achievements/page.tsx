import { getMergedAuthorTarget } from "@/db/queries/authors";
import { permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AchievementHistoryLayout } from "@/components/achievements/achievement-history-layout";
import { AchievementShowcase } from "@/components/achievements/achievement-showcase";
import { FeaturedAchievementShowcase } from "@/components/achievements/featured-achievement-showcase";
import { PublicSiteHeader } from "@/components/archive/public-site-header";
import { getAchievementSettings } from "@/db/queries/achievement-settings";
import { getAchievementShowcase } from "@/db/queries/achievements";
import { getPublicUserProfile } from "@/db/queries/friends";
import { getPublicAuthorLevel } from "@/db/queries/reputation";
import { getCurrentAdminUser } from "@/lib/auth/admin-auth";
import { getCurrentAuthor } from "@/lib/auth/author-auth";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";

import { PublicUserHeader } from "../public-user-header";

type PageProps = { params: Promise<{ id: string }> };

function parseId(value: string) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const id = parseId((await params).id)
  if (!id) return {}
  const [current, admin] = await Promise.all([getCurrentAuthor(), getCurrentAdminUser()])
  const profile = await getPublicUserProfile(id, current?.id, Boolean(admin))
  return profile?.canViewJournal ? { title: `Ачивки — ${profile.name}` } : {}
}

export default async function PublicUserAchievementsPage({ params }: PageProps) {
  const id = parseId((await params).id)
  if (!id) notFound()
  const mergedTarget = await getMergedAuthorTarget(id)
  if (mergedTarget) permanentRedirect(`/users/${mergedTarget}/achievements`)
  const headerState = await getPublicSiteHeaderState()
  const current = headerState.author
  const isAdmin = headerState.currentAdminUser
  const profile = await getPublicUserProfile(id, current?.id, isAdmin)
  if (!profile || !profile.canViewJournal) notFound()
  const [items, settings, level] = await Promise.all([
    getAchievementShowcase(profile.id),
    getAchievementSettings(),
    getPublicAuthorLevel(profile.id),
  ])
  const basePath = `/users/${profile.id}`

  return (
    <main className="archive-page flex min-h-0 flex-1 flex-col px-3 py-4 text-stone-950 sm:px-5 lg:px-7 public-profile-content">
      <div className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-3">
        <PublicSiteHeader {...headerState.headerProps} />
        <PublicUserHeader currentAdmin={isAdmin} currentAuthor={Boolean(current)} level={level} profile={profile} returnTo={`${basePath}/achievements`} />
        <FeaturedAchievementShowcase
          defaultShowcaseBackgroundImageUrl={settings.defaultShowcaseBackgroundImageUrl}
          items={items}
        />
        <AchievementHistoryLayout items={items}>
          <div className="archive-paper archive-panel flex h-full min-h-0 flex-col p-4 sm:p-5" data-seasonal-surface="achievements">
            <AchievementShowcase items={items} title="Ачивки" emptyText="У этого автора пока нет ачивок." />
          </div>
        </AchievementHistoryLayout>
      </div>
    </main>
  )
}
