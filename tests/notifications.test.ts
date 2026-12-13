import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"

import {
  getAdminSubmissionStatusLabel,
  getNotificationHref,
  getNotificationEntityType,
  getNotificationRecipientType,
  getNotificationTitle,
  isAdminSubmissionNotificationType,
} from "../src/lib/notifications/catalog"
import {
  formatExternalNotificationText,
  getExternalNotificationRoute,
  parseExternalNotificationRouteForm,
  SUBMISSION_CREATED_NOTIFICATION_TYPES,
} from "../src/lib/notifications/routes"

const schemaSource = readFileSync("src/db/schema.ts", "utf8")
const migrationSource = readFileSync("drizzle-archive/pre-baseline/0067_notifications.sql", "utf8")
const catalogSource = readFileSync("src/lib/domain-events/catalog.ts", "utf8")
const registrySource = readFileSync("src/lib/domain-events/registry.ts", "utf8")
const consumerSource = readFileSync("src/lib/notifications/consumer.ts", "utf8")
const externalSource = readFileSync("src/lib/notifications/external.ts", "utf8")
const transportOutboxSource = readFileSync("src/db/queries/notification-transport-outbox.ts", "utf8")
const transportDeliverySource = readFileSync("src/lib/notifications/outbox-delivery.ts", "utf8")
const transportPolicySource = readFileSync("src/lib/notifications/outbox-policy.ts", "utf8")
const transportOutboxMigrationSource = readFileSync("drizzle-archive/pre-baseline/0085_notification_transport_outbox.sql", "utf8")
const routesSource = readFileSync("src/lib/notifications/routes.ts", "utf8")
const routesQuerySource = readFileSync("src/db/queries/notification-transport-routes.ts", "utf8")
const routesMigrationSource = readFileSync("drizzle-archive/pre-baseline/0069_notification_transport_routes.sql", "utf8")
const telegramApiSource = readFileSync("src/lib/notifications/transports/telegram-api.ts", "utf8")
const mediaSource = readFileSync("src/db/queries/media-items.ts", "utf8")
const franchiseSource = readFileSync("src/db/queries/franchises.ts", "utf8")
const reviewSource = readFileSync("src/db/queries/contribution-reviews.ts", "utf8")
const inboxHostSource = readFileSync("src/components/notifications/notification-inbox.tsx", "utf8")
const inboxSource = readFileSync("src/lib/notifications/inbox.ts", "utf8")
const authorApiSource = readFileSync("src/app/api/notifications/route.ts", "utf8")
const authorDeleteApiSource = readFileSync("src/app/api/notifications/[id]/route.ts", "utf8")
const adminApiSource = readFileSync("src/app/api/admin/notifications/route.ts", "utf8")
const adminDeleteApiSource = readFileSync("src/app/api/admin/notifications/[id]/route.ts", "utf8")
const authorReadApiSource = readFileSync("src/app/api/notifications/[id]/read/route.ts", "utf8")
const adminReadApiSource = readFileSync("src/app/api/admin/notifications/[id]/read/route.ts", "utf8")
const notificationQuerySource = readFileSync("src/db/queries/notifications.ts", "utf8")
const dispatcherSource = readFileSync("src/lib/domain-events/dispatcher.ts", "utf8")

describe("notifications schema", () => {
  it("stores an inbox row per recipient with unread and list indexes", () => {
    assert.match(schemaSource, /export const notifications = pgTable/)
    assert.match(schemaSource, /recipientType: text\("recipient_type"\)\.notNull\(\)/)
    assert.match(schemaSource, /recipientId: integer\("recipient_id"\)\.notNull\(\)/)
    assert.match(migrationSource, /notifications_recipient_created_at_idx[\s\S]*created_at" DESC/)
    assert.match(migrationSource, /notifications_recipient_unread_idx[\s\S]*read_at" is null/)
    assert.match(migrationSource, /recipient_type" in \('admin', 'author'\)/)
    assert.doesNotMatch(migrationSource, /websocket|web_push|notification_preference/i)
    assert.match(schemaSource, /export const notificationTransportRoutes = pgTable/)
    assert.match(routesMigrationSource, /notification_transport_routes/)
    assert.match(routesMigrationSource, /CHECK \("code" in \('submission_created'\)\)/)
    assert.doesNotMatch(routesMigrationSource, /CREATE INDEX/)
    assert.match(schemaSource, /EXTERNAL_NOTIFICATION_ROUTE_CODES/)
  })
})

describe("notification domain events", () => {
  it("declares submitted and approved facts without replacing published events", () => {
    for (const type of [
      "media.submitted",
      "media.approved",
      "franchise.submitted",
      "franchise.approved",
      "media-franchise.submitted",
      "media-franchise.approved",
      "media-franchise.removal.requested",
      "media-franchise.removal.approved",
      "review.submitted",
      "review.approved",
      "genre-request.created",
      "platform-request.created",
      "creator-request.created",
      "author.registration.submitted",
    ]) {
      assert.match(catalogSource, new RegExp(`"${type.replaceAll(".", "\\.")}"`))
    }
    assert.match(catalogSource, /"media\.published"/)
    assert.match(catalogSource, /"review\.published"/)
    assert.match(catalogSource, /"media-franchise\.published"/)
  })

  it("emits media submission and approval only on the review queue transitions", () => {
    assert.match(
      mediaSource,
      /item\?\.publicationStatus === "submitted"[\s\S]*type: "media\.submitted"/,
    )
    assert.match(
      mediaSource,
      /createdByAuthorId: mediaItems\.createdByAuthorId[\s\S]*type: "media\.published"[\s\S]*type: "media\.approved"/,
    )
    assert.doesNotMatch(
      mediaSource,
      /updateAdminMediaItemPublicationStatus[\s\S]*type: "media\.approved"/,
    )
  })

  it("does not emit franchise events for series bundled into a media submission", () => {
    assert.match(franchiseSource, /export async function moveAuthorFranchisesForMediaSubmission/)
    const moveStart = franchiseSource.indexOf("export async function moveAuthorFranchisesForMediaSubmission")
    const moveEnd = franchiseSource.indexOf("function getSubmittedFranchiseWithoutSubmittedMediaCondition")
    const moveSource = franchiseSource.slice(moveStart, moveEnd)
    assert.doesNotMatch(moveSource, /appendEvent/)
    assert.doesNotMatch(moveSource, /franchise\.submitted/)
  })

  it("publishes trusted franchise changes without producing removal requests", () => {
    const start = franchiseSource.indexOf("export async function requestAuthorMediaItemFranchiseRemoval");
    const end = franchiseSource.indexOf("export async function getAuthorFranchiseSubmissions", start);
    const authorWrites = franchiseSource.slice(start, end);
    assert.doesNotMatch(authorWrites, /type: "franchise\.submitted"|type: "media-franchise\.submitted"|type: "media-franchise\.removal\.requested"/);
    assert.match(authorWrites, /type: "media-franchise\.published"/);
    assert.match(authorWrites, /type: "media-franchise\.removed"/);
  })

  it("emits review.submitted on the status transition and review.approved only from submitted", () => {
    assert.match(
      reviewSource,
      /input\.status === "submitted" && existing\.status !== "submitted"[\s\S]*type: "review\.submitted"/,
    )
    assert.match(
      reviewSource,
      /input\.status === "submitted"[\s\S]*type: "review\.submitted"/,
    )
    assert.match(
      reviewSource,
      /previous\.status === "submitted"[\s\S]*type: "review\.approved"/,
    )
  })
})

describe("notification consumer", () => {
  it("registers a claim-then-insert consumer for all inbox events", () => {
    assert.match(registrySource, /notificationDomainEventConsumer/)
    assert.match(consumerSource, /key: "notifications\.create"/)
    assert.match(consumerSource, /listAdminUserIds\(tx\)/)
    assert.match(notificationQuerySource, /insertNotifications/)
    assert.match(notificationQuerySource, /eq\(notifications\.recipientType, input\.recipientType\)/)
    assert.match(notificationQuerySource, /isNull\(notifications\.readAt\)/)
    assert.match(dispatcherSource, /followUpEventIds\.map\(id => enqueueDomainEventDispatch\(id, context\.jobGuard\)\)/)
  })

  it("fans out to external transports through a retryable transactional outbox", () => {
    assert.match(consumerSource, /insert\(notificationTransportOutbox\)[\s\S]*onConflictDoNothing/)
    assert.doesNotMatch(consumerSource, /fetch\(|TelegramTransport|api\.telegram/)
    assert.match(transportOutboxMigrationSource, /notification_transport_outbox_delivery_idx/)
    assert.match(transportOutboxMigrationSource, /'notification-transport-delivery'[\s\S]*'\* \* \* \* \*'/)
    assert.match(transportOutboxSource, /\.for\("update", \{ skipLocked: true \}\)/)
    assert.match(transportOutboxSource, /attempts: sql`\$\{notificationTransportOutbox\.attempts\} \+ 1`/)
    assert.match(transportOutboxSource, /leaseToken = randomUUID\(\)/)
    assert.match(transportOutboxSource, /eq\(notificationTransportOutbox\.leaseToken, leaseToken\)/)
    assert.match(transportOutboxSource, /eq\(notificationTransportOutbox\.status, "sending"\)/)
    assert.match(transportOutboxMigrationSource, /PRIMARY KEY\("event_id","transport","recipient"\)/)
    assert.match(transportPolicySource, /attempts >= NOTIFICATION_TRANSPORT_MAX_ATTEMPTS \? "failed" as const : "pending" as const/)
    assert.match(transportDeliverySource, /sendClaimedMessage\(message, signal, jobGuard\)/)
    assert.match(externalSource, /getEnabledExternalTransportCodes\(event\.type\)/)
    assert.match(externalSource, /new TelegramTransport/)
    assert.match(externalSource, /if \(!transport\.isReady\(\)\) throw new Error/)
    assert.match(externalSource, /throw new Error\(`Telegram notification failed/)
    assert.doesNotMatch(externalSource, /export function formatExternalNotificationText/)
    assert.match(telegramApiSource, /export class TelegramTransport/)
    assert.doesNotMatch(telegramApiSource, /submitted|notification type|заявк/i)
  })
})

describe("notification catalog", () => {
  it("routes provider requests and confirmed registrations to the admin inbox and submission transport", () => {
    const cases = [
      ["genre-request.created", "Новая заявка на жанр", "genre-request", "/admin/genre-requests/42"],
      ["platform-request.created", "Новая заявка на платформу", "platform-request", "/admin/platform-requests/42"],
      ["creator-request.created", "Новая заявка на создателя", "creator-request", "/admin/creator-requests/42"],
      ["author.registration.submitted", "Новая заявка на регистрацию автора", "author-registration", "/admin/authors/42/edit"],
    ] as const

    for (const [type, title, entityType, href] of cases) {
      assert.equal(getNotificationRecipientType(type), "admin", type)
      assert.equal(getNotificationTitle(type), title, type)
      assert.equal(getNotificationEntityType(type), entityType, type)
      assert.equal(getNotificationHref({ type, entityId: "42", franchiseCode: null, mediaItemCode: null }), href, type)
      assert.equal(getExternalNotificationRoute(type)?.code, "submission_created", type)
      assert.equal(
        formatExternalNotificationText({ title, body: "Имя из базы", href, siteOrigin: "https://zadrotto.example" }),
        `${title}\nИмя из базы\nhttps://zadrotto.example${href}`,
        type,
      )
    }

    assert.equal(isAdminSubmissionNotificationType("genre-request.created"), true)
    assert.equal(isAdminSubmissionNotificationType("creator-request.created"), true)
    assert.equal(isAdminSubmissionNotificationType("author.registration.submitted"), false, "registration is informational after activation")
  })

  it("maps each type to copy, audience, and href", () => {
    assert.equal(getNotificationTitle("media.submitted"), "Новая заявка на запись")
    assert.equal(getNotificationTitle("review.approved"), "Рецензия одобрена")
    assert.equal(getNotificationTitle("author.level-achieved"), "Новый уровень")
    assert.equal(getNotificationTitle("author.trusted-granted"), "Получен статус Trusted")
    assert.equal(getNotificationRecipientType("media.submitted"), "admin")
    assert.equal(getNotificationRecipientType("automoderation.approved"), "admin")
    assert.equal(getNotificationRecipientType("media-franchise.removal.requested"), "admin")
    assert.equal(getNotificationRecipientType("franchise.approved"), "author")
    assert.equal(getNotificationRecipientType("author.level-achieved"), "author")
    assert.equal(getNotificationRecipientType("author.trusted-granted"), "author")
    assert.equal(
      getNotificationHref({
        entityId: "1",
        franchiseCode: null,
        mediaItemCode: null,
        type: "author.level-achieved",
      }),
      "/author/profile",
    )
    assert.equal(
      getNotificationHref({
        entityId: "12",
        franchiseCode: null,
        mediaItemCode: null,
        type: "media.submitted",
      }),
      "/admin/media/12/edit",
    )
    assert.equal(
      getNotificationHref({
        entityId: "12",
        franchiseCode: null,
        mediaItemCode: "film-matrix",
        type: "media.approved",
      }),
      "/media/film-matrix",
    )
    assert.equal(
      getNotificationHref({
        entityId: "4",
        franchiseCode: null,
        mediaItemCode: null,
        type: "franchise.submitted",
      }),
      "/admin/series",
    )
    assert.equal(
      getNotificationHref({
        entityId: "4",
        franchiseCode: "series-witcher",
        mediaItemCode: null,
        type: "franchise.approved",
      }),
      "/archive?series=series-witcher",
    )
    assert.equal(
      getNotificationHref({
        entityId: "9",
        franchiseCode: null,
        mediaItemCode: null,
        type: "review.submitted",
      }),
      "/admin/reviews/9",
    )
    assert.equal(
      getNotificationHref({
        entityId: "9",
        franchiseCode: null,
        mediaItemCode: "film-matrix",
        type: "review.approved",
      }),
      "/media/film-matrix",
    )
    assert.deepEqual(
      [...SUBMISSION_CREATED_NOTIFICATION_TYPES].sort(),
      [
        "author.registration.submitted",
        "creator-request.created",
        "franchise.submitted",
        "genre-request.created",
        "media-franchise.removal.requested",
        "media-franchise.submitted",
        "media.submitted",
        "platform-request.created",
        "review.submitted",
      ],
    )
    assert.equal(getExternalNotificationRoute("media.submitted")?.code, "submission_created")
    assert.equal(getExternalNotificationRoute("franchise.submitted")?.code, "submission_created")
    assert.equal(getExternalNotificationRoute("media-franchise.submitted")?.code, "submission_created")
    assert.equal(getExternalNotificationRoute("media-franchise.removal.requested")?.code, "submission_created")
    assert.equal(getExternalNotificationRoute("review.submitted")?.code, "submission_created")
    assert.equal(getExternalNotificationRoute("media.approved"), null)
    assert.equal(getExternalNotificationRoute("automoderation.approved")?.code, "auto_moderation_approved")
    assert.equal(getExternalNotificationRoute("review.approved"), null)
    assert.equal(
      formatExternalNotificationText({
        title: "Новая заявка на запись",
        body: "Матрица",
        href: "/admin/media/12/edit",
        siteOrigin: "https://zadrotto.example",
      }),
      "Новая заявка на запись\nМатрица\nhttps://zadrotto.example/admin/media/12/edit",
    )
    assert.equal(
      formatExternalNotificationText({
        title: "Новая заявка на запись",
        body: "Матрица",
        href: "/admin/media/12/edit",
        siteOrigin: null,
      }),
      "Новая заявка на запись\nМатрица\n/admin/media/12/edit",
    )
    assert.equal(
      formatExternalNotificationText({
        title: "Новая заявка на запись",
        body: "Матрица",
        href: null,
        siteOrigin: "https://zadrotto.example",
      }),
      "Новая заявка на запись\nМатрица",
    )
    const enabled = new FormData()
    enabled.set("submission_created_telegram", "1")
    assert.deepEqual(parseExternalNotificationRouteForm(enabled), {
      auto_moderation_approved: [],
      provider_daily_quota_exhausted: [],
      bug_report_created: [],
      submission_created: ["telegram"],
    })
    assert.deepEqual(parseExternalNotificationRouteForm(new FormData()), {
      auto_moderation_approved: [],
      provider_daily_quota_exhausted: [],
      bug_report_created: [],
      submission_created: [],
    })
    assert.match(routesSource, /label: "Новая заявка"/)
    assert.match(routesSource, /связи/)
    assert.doesNotMatch(routesSource, /тайтл/i)
    assert.doesNotMatch(routesSource, /getNotificationRecipientType/)
    assert.match(routesQuerySource, /saveNotificationTransportRoutes[\s\S]*insert\(notificationTransportRoutes\)[\s\S]*insert\(adminActivityLogs\)/)
  })
})

describe("notification polling", () => {
  it("polls the matching session API and skips hidden tabs and guests", () => {
    assert.match(inboxHostSource, /const POLL_INTERVAL_MS = 30_000/)
    assert.match(inboxHostSource, /document\.visibilityState !== "visible"/)
    assert.match(inboxHostSource, /if \(authenticatedRef\.current\)/)
    assert.match(inboxHostSource, /isAdminRoute \? "\/api\/admin\/notifications" : "\/api\/notifications"/)
    assert.match(authorApiSource, /getCurrentAuthor\(\)/)
    assert.match(adminApiSource, /getCurrentAdminUser\(\)/)
    assert.match(authorReadApiSource, /recipientType: "author"/)
    assert.match(adminReadApiSource, /recipientType: "admin"/)
    assert.match(authorReadApiSource, /markRecipientNotificationRead/)
    assert.match(adminReadApiSource, /markRecipientNotificationRead/)
  })

  it("refreshes server-rendered admin request counters after a fresh notification", () => {
    assert.match(inboxHostSource, /import \{ usePathname, useRouter, useSearchParams \} from "next\/navigation"/)
    assert.match(inboxHostSource, /if \(freshItems\.length > 0\)[\s\S]*if \(audienceRef\.current\) \{[\s\S]*router\.refresh\(\)/)
  })

  it("marks unread notifications as read when they become visible in the open inbox", () => {
    assert.match(inboxHostSource, /new IntersectionObserver/)
    assert.match(inboxHostSource, /root: scrollContainer, threshold: 0\.75/)
    assert.match(inboxHostSource, /data-notification-id=\{item\.readAt \? undefined : item\.id\}/)
    assert.match(inboxHostSource, /void inbox\?\.markRead\(id\)/)
  })
})

describe("admin submission inbox status", () => {
  it("maps the current entity status to a Russian caption", () => {
    assert.equal(getAdminSubmissionStatusLabel("submitted"), null)
    assert.equal(getAdminSubmissionStatusLabel("published"), "Уже опубликована")
    assert.equal(getAdminSubmissionStatusLabel("rejected"), "Уже отклонена")
    assert.equal(getAdminSubmissionStatusLabel("private"), "Снята с модерации")
    assert.equal(getAdminSubmissionStatusLabel("draft"), "Снята с модерации")
    assert.equal(getAdminSubmissionStatusLabel("hidden"), "Снята с модерации")
    assert.equal(getAdminSubmissionStatusLabel(null), "Уже обработана")
    assert.equal(isAdminSubmissionNotificationType("media.submitted"), true)
    assert.equal(isAdminSubmissionNotificationType("review.submitted"), true)
    assert.equal(isAdminSubmissionNotificationType("media.approved"), false)
    assert.equal(isAdminSubmissionNotificationType("review.approved"), false)
  })

  it("does not count resolved admin submissions as unread", () => {
    assert.match(notificationQuerySource, /export const adminSubmissionStillOpenSql/)
    assert.match(
      notificationQuerySource,
      /recipientType === "admin" \? \[adminSubmissionStillOpenSql\] : \[\]/,
    )
    assert.match(notificationQuerySource, /when 'media.submitted' then exists/)
    assert.match(notificationQuerySource, /when 'franchise.submitted' then exists/)
    assert.match(notificationQuerySource, /when 'media-franchise.submitted' then exists/)
    assert.match(notificationQuerySource, /when 'media-franchise.removal.requested' then exists/)
    assert.match(notificationQuerySource, /when 'review.submitted' then exists/)
    assert.match(notificationQuerySource, /mediaItems.publicationStatus\} = 'submitted'/)
    assert.match(notificationQuerySource, /mediaItemFranchiseRemovalRequests/)
    assert.doesNotMatch(
      notificationQuerySource,
      /recipientType === "author" \? \[adminSubmissionStillOpenSql\]/,
    )
  })

  it("refreshes the inbox after same-page moderation redirects", () => {
    assert.match(inboxHostSource, /useSearchParams\(\)/)
    assert.match(
      inboxHostSource,
      /NotificationSearchParamsWatcher[\s\S]*searchParams\.toString\(\)[\s\S]*void refresh\(\)/,
    )
    assert.match(
      inboxHostSource,
      /<NotificationSearchParamsWatcher refresh=\{checkNotifications\} \/>/,
    )
  })

  it("renders the current moderation outcome in the inbox", () => {
    assert.match(inboxSource, /statusLabel: item.statusLabel/)
    assert.match(inboxHostSource, /item.statusLabel/)
    assert.match(inboxHostSource, /isMuted = Boolean\(item.readAt \|\| item.statusLabel\)/)
    assert.match(inboxHostSource, /item.statusLabel \? \(/)
    assert.equal(
      getNotificationHref({
        entityId: "12",
        franchiseCode: null,
        mediaItemCode: "film-matrix",
        type: "media.submitted",
      }),
      "/admin/media/12/edit",
    )
    assert.equal(
      getNotificationHref({
        entityId: "12",
        franchiseCode: null,
        mediaItemCode: "film-matrix",
        type: "media.approved",
      }),
      "/media/film-matrix",
    )
  })
})

describe("notification deletion", () => {
  it("deletes one or all inbox rows for the current recipient only", () => {
    assert.match(notificationQuerySource, /export async function deleteNotification/)
    assert.match(notificationQuerySource, /export async function deleteAllRecipientNotifications/)
    assert.match(
      notificationQuerySource,
      /eq\(notifications\.id, input\.notificationId\),[\s\S]*eq\(notifications\.recipientType, input\.recipientType\),[\s\S]*eq\(notifications\.recipientId, input\.recipientId\)/,
    )
    assert.match(
      notificationQuerySource,
      /deleteAllRecipientNotifications[\s\S]*eq\(notifications\.recipientType, input\.recipientType\),[\s\S]*eq\(notifications\.recipientId, input\.recipientId\)/,
    )
    assert.doesNotMatch(notificationQuerySource, /delete\(notifications\)[\s\S]*\.where\(\s*undefined/)
    assert.match(adminApiSource, /export async function DELETE/)
    assert.match(adminApiSource, /deleteAllInboxNotifications/)
    assert.match(adminApiSource, /recipientType: "admin"/)
    assert.match(adminDeleteApiSource, /export async function DELETE/)
    assert.match(adminDeleteApiSource, /deleteRecipientNotification/)
    assert.match(adminDeleteApiSource, /recipientType: "admin"/)
    assert.match(authorApiSource, /export async function DELETE/)
    assert.match(authorApiSource, /deleteAllInboxNotifications/)
    assert.match(authorApiSource, /recipientType: "author"/)
    assert.match(authorDeleteApiSource, /export async function DELETE/)
    assert.match(authorDeleteApiSource, /deleteRecipientNotification/)
    assert.match(authorDeleteApiSource, /recipientType: "author"/)
  })

  it("lets admins and authors remove notifications from a bounded scrollable inbox", () => {
    assert.match(inboxHostSource, /method: "DELETE"/)
    assert.match(inboxHostSource, /Удалить все/)
    assert.match(inboxHostSource, /Точно удалить все\?/)
    assert.match(inboxHostSource, /inbox\.deleteOne\(item\.id\)/)
    assert.match(inboxHostSource, /max-h-\[min\(28rem,calc\(100vh-8rem\)\)\] overflow-y-auto overscroll-contain/)
  })
})
