import { COVER_PROVIDER_LABELS } from "@/lib/covers/provider-settings";
import { parseProviderQuotaAlert } from "@/lib/covers/provider-quota-alert-model";
import { and, eq } from "drizzle-orm"

import {
  authors,
  creatorRequests,
  genreRequests,
  platformRequests,
  contributionReviews,
  contributions,
  bugReports,
  franchises,
  mediaItems,
} from "@/db/schema"
import type { DbTransaction } from "@/db/transaction"
import type { PersistedDomainEvent } from "@/lib/domain-events/catalog"
import {
  getMediaFranchiseEntityId,
  getNotificationEntityType,
  getNotificationTitle,
  isNotificationType,
  type NotificationType,
} from "@/lib/notifications/catalog"

async function getMediaItemTitle(tx: DbTransaction, mediaItemId: number) {
  const [item] = await tx
    .select({ title: mediaItems.title })
    .from(mediaItems)
    .where(eq(mediaItems.id, mediaItemId))
    .limit(1)
  return item?.title ?? null
}

async function getFranchiseTitle(tx: DbTransaction, franchiseId: number) {
  const [franchise] = await tx
    .select({ title: franchises.title })
    .from(franchises)
    .where(eq(franchises.id, franchiseId))
    .limit(1)
  return franchise?.title ?? null
}

async function getMediaFranchiseBody(
  tx: DbTransaction,
  mediaItemId: number,
  franchiseId: number,
) {
  const [mediaTitle, franchiseTitle] = await Promise.all([
    getMediaItemTitle(tx, mediaItemId),
    getFranchiseTitle(tx, franchiseId),
  ])
  if (!mediaTitle || !franchiseTitle) return null
  return `${mediaTitle} → ${franchiseTitle}`
}

async function getReviewTitle(tx: DbTransaction, contributionId: number) {
  const [review] = await tx
    .select({ title: contributionReviews.title })
    .from(contributionReviews)
    .innerJoin(contributions, eq(contributions.id, contributionReviews.contributionId))
    .where(and(eq(contributions.id, contributionId), eq(contributions.type, "review")))
    .limit(1)
  return review?.title ?? null
}

async function getBugReportBody(tx: DbTransaction, bugReportId: number) {
  const [report] = await tx
    .select({ description: bugReports.description })
    .from(bugReports)
    .where(eq(bugReports.id, bugReportId))
    .limit(1)
  return report?.description ?? null
}

export async function resolveNotificationDraft(tx: DbTransaction, event: PersistedDomainEvent) {
  if (!isNotificationType(event.type)) return null
  const type: NotificationType = event.type

  let body: string | null = null
  let entityId: string | null = null
  let authorId = 0

  if (event.type === "provider.daily-quota-exhausted") {
    const alert = parseProviderQuotaAlert(JSON.stringify(event.payload));
    if (!alert) return null;
    const mode = alert.mode === "interactive" ? "Ручные запросы" : "Фоновые запросы";
    const day = new Date(alert.windowStart).toISOString().slice(0, 10);
    body = `${COVER_PROVIDER_LABELS[alert.providerCode]}: ${mode.toLowerCase()} — ${alert.used} из ${alert.limit} за ${day} (UTC).`;
    entityId = alert.providerCode;
  } else if (event.type === "platform-request.created") {
    const { requestId } = event.payload as { requestId: number }
    const [request] = await tx.select({ name: platformRequests.externalPlatformName })
      .from(platformRequests).where(eq(platformRequests.id, requestId)).limit(1)
    body = request?.name ?? null
    entityId = String(requestId)
  } else if (event.type === "genre-request.created") {
    const { requestId } = event.payload as { requestId: number }
    const [request] = await tx.select({ name: genreRequests.externalGenreName })
      .from(genreRequests).where(eq(genreRequests.id, requestId)).limit(1)
    body = request?.name ?? null
    entityId = String(requestId)
  } else if (event.type === "creator-request.created") {
    const { requestId } = event.payload as { requestId: number }
    const [request] = await tx.select({ name: creatorRequests.externalCreatorName })
      .from(creatorRequests).where(eq(creatorRequests.id, requestId)).limit(1)
    body = request?.name ?? null
    entityId = String(requestId)
  } else if (event.type === "author.registration.submitted") {
    const payload = event.payload as { authorId: number }
    const [author] = await tx.select({ name: authors.name })
      .from(authors).where(eq(authors.id, payload.authorId))
      .limit(1)
    body = author?.name ?? null
    entityId = String(payload.authorId)
    authorId = payload.authorId
  } else if (event.type === "author.level-achieved") {
    const payload = event.payload as { authorId: number; level: number }
    body = `Теперь у вас уровень ${payload.level}.`
    entityId = String(payload.authorId)
    authorId = payload.authorId
  } else if (event.type === "author.trusted-granted") {
    const payload = event.payload as { authorId: number }
    body = "Теперь вам доступна автопубликация записей и изменений каталога."
    entityId = String(payload.authorId)
    authorId = payload.authorId
  } else if (
    event.type === "media.submitted" ||
    event.type === "media.approved" ||
    event.type === "automoderation.approved"
  ) {
    const payload = event.payload as { authorId: number; mediaItemId?: number; subjectKey?: string }
    const mediaItemId = payload.mediaItemId ?? Number(payload.subjectKey)
    body = await getMediaItemTitle(tx, mediaItemId)
    entityId = String(mediaItemId)
    authorId = payload.authorId
  } else if (event.type === "franchise.submitted" || event.type === "franchise.approved") {
    const payload = event.payload as { authorId: number; franchiseId: number }
    body = await getFranchiseTitle(tx, payload.franchiseId)
    entityId = String(payload.franchiseId)
    authorId = payload.authorId
  } else if (
    event.type === "media-franchise.submitted"
    || event.type === "media-franchise.approved"
    || event.type === "media-franchise.removal.requested"
    || event.type === "media-franchise.removal.approved"
  ) {
    const payload = event.payload as { authorId: number; franchiseId: number; mediaItemId: number }
    body = await getMediaFranchiseBody(tx, payload.mediaItemId, payload.franchiseId)
    entityId = getMediaFranchiseEntityId(payload.mediaItemId, payload.franchiseId)
    authorId = payload.authorId
  } else if (event.type === "bug-report.created") {
    const payload = event.payload as { authorId: number; bugReportId: number }
    body = await getBugReportBody(tx, payload.bugReportId)
    entityId = String(payload.bugReportId)
    authorId = payload.authorId
  } else {
    const payload = event.payload as { authorId: number; contributionId: number; mediaItemId: number }
    body = await getReviewTitle(tx, payload.contributionId)
    entityId = String(payload.contributionId)
    authorId = payload.authorId
  }

  if (!body || !entityId) return null

  return {
    authorId,
    body,
    entityId,
    entityType: getNotificationEntityType(type),
    title: getNotificationTitle(type),
    type,
  }
}
