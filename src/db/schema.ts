import type { JobQueue, JobPriority } from "@/lib/jobs/scheduling";
import type { Preview, ResultCategory } from "@/lib/collection-import/background-model";
import type { ImportedCollectionEntry } from "@/lib/collection-import/types";
import { sql } from "drizzle-orm";
import type { CoverAttribution, CoverImageType } from "@/lib/covers/types";
import type { GameCompanyReference } from "@/lib/creators/game-companies";
import {
  check,
  type AnyPgColumn,
  boolean,
  bigint,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { FIRST_EXPERIENCED_PRECISIONS } from "@/lib/authors/media-experiences";
import {
  BUG_REPORT_ENTITY_TYPES,
  BUG_REPORT_STATUSES,
  type BugReportClientContext,
  type BugReportEntityType,
  type BugReportStatus,
} from "@/lib/bug-reports/model";
import { CONTRIBUTION_STATUSES, CONTRIBUTION_TYPES } from "@/lib/contributions/model";
import { AUTHOR_MEDIA_STATUSES, type AuthorMediaStatus } from "@/lib/media/author-media-status";
import { METADATA_ISSUE_LABELS } from "@/lib/media/metadata-issue";
import { PUBLISHED_PUBLICATION_STATUS, PUBLICATION_STATUSES } from "@/lib/media/publication-status";
import { JOB_RUN_SOURCES, JOB_RUN_STATUSES } from "@/lib/jobs/model";
import { TELEGRAM_TRANSPORT_CODE } from "@/lib/notifications/transports/catalog";
import { EXTERNAL_NOTIFICATION_ROUTE_CODES } from "@/lib/notifications/routes";
import { REVIEW_REACTION_TYPES } from "@/lib/reviews/reactions";
import { normalizeSearchSql, normalizedSearchIndexSql } from "@/db/search";
import {
  ACHIEVEMENT_RARITIES,
  DEFAULT_ACHIEVEMENT_RARITY,
  type AchievementRarity,
} from "@/lib/achievements/model";
import {
  REPUTATION_ACTION_CODES,
  type ReputationActionCode,
  type ReputationOutcome,
  type ReputationSystemStatus,
} from "@/lib/reputation/model";

export const publicationStatusEnum = pgEnum("publication_status", PUBLICATION_STATUSES);
export const contributionTypeEnum = pgEnum("contribution_type", CONTRIBUTION_TYPES);
export const contributionStatusEnum = pgEnum("contribution_status", CONTRIBUTION_STATUSES);
export const friendshipStatusEnum = pgEnum("friendship_status", ["pending", "accepted"]);
export const firstExperiencedPrecisionEnum = pgEnum(
  "first_experienced_precision",
  FIRST_EXPERIENCED_PRECISIONS,
);
export const editorialDocumentKindEnum = pgEnum("editorial_document_kind", ["collection", "article"]);
export const editorialDocumentBlockTypeEnum = pgEnum("editorial_document_block_type", ["media", "heading", "text", "entry_group"]);

// DDL cannot bind parameters. Escape code-owned enum values before emitting CHECK literals.
const schemaStringLiteral = (value: string) => sql.raw(`'${value.replaceAll("'", "''")}'`);

const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const franchises = pgTable("franchises", {
  id: serial("id").primaryKey(),
  parentId: integer("parent_id").references((): AnyPgColumn => franchises.id, {
    onDelete: "restrict",
  }),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  originalTitle: text("original_title"),
  description: text("description"),
  createdByAuthorId: integer("created_by_author_id").references(() => authors.id, {
    onDelete: "set null",
  }),
  publicationStatus: publicationStatusEnum("publication_status")
    .default(PUBLISHED_PUBLICATION_STATUS)
    .notNull(),
  ...timestamps(),
}, (table) => [
  index("franchises_feed_author_created_idx").on(table.createdByAuthorId, sql`${table.createdAt} desc`, sql`${table.id} desc`).where(sql`${table.publicationStatus}='published'`),
  index("franchises_feed_created_idx").on(sql`${table.createdAt} desc`, sql`${table.id} desc`).where(sql`${table.publicationStatus}='published'`),
  index("franchises_parent_id_idx").on(table.parentId),
  index("franchises_created_by_author_id_idx").on(table.createdByAuthorId),
  index("franchises_publication_status_idx").on(table.publicationStatus),
  index("franchises_title_search_idx").using("gin", normalizedSearchIndexSql(table.title)),
  index("franchises_original_title_search_idx").using("gin", normalizedSearchIndexSql(table.originalTitle)),
  index("franchises_code_search_idx").using("gin", normalizedSearchIndexSql(table.code)),
  check(
    "franchises_parent_not_self_check",
    sql`${table.parentId} is null or ${table.parentId} <> ${table.id}`,
  ),
]);

export const mediaTypes = pgTable("media_types", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  isPubliclyAvailable: boolean("is_publicly_available").default(false).notNull(),
  isAvailableToGuests: boolean("is_available_to_guests").default(false).notNull(),
  enabledByDefault: boolean("enabled_by_default").default(true).notNull(),
  ...timestamps(),
});

export const authorAccessProfiles = pgTable("author_access_profiles", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  isSystem: boolean("is_system").default(false).notNull(),
  canPublishMediaWithoutReview: boolean("can_publish_media_without_review")
    .default(false)
    .notNull(),
  canPublishFranchisesWithoutReview: boolean("can_publish_franchises_without_review")
    .default(false)
    .notNull(),
  canPublishCollectionsWithoutReview: boolean("can_publish_collections_without_review")
    .default(false)
    .notNull(),
  canPublishReviewsWithoutReview: boolean("can_publish_reviews_without_review")
    .default(false)
    .notNull(),
  maxDraftMediaItems: integer("max_draft_media_items"),
  maxDraftMediaItemsPerDay: integer("max_draft_media_items_per_day"),
  maxUploadBytes: integer("max_upload_bytes"),
  maxFilesPerMediaItem: integer("max_files_per_media_item"),
  coverSearchesPerMinute: integer("cover_searches_per_minute"),
  coverSearchesPerHour: integer("cover_searches_per_hour"),
  coverSearchesPerDay: integer("cover_searches_per_day"),
  ...timestamps(),
});

export const authorRegistrationSettings = pgTable(
  "author_registration_settings",
  {
    id: integer("id").primaryKey().default(1),
    accessProfileId: integer("access_profile_id").references(() => authorAccessProfiles.id, {
      onDelete: "restrict",
    }),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check("author_registration_settings_singleton_id_check", sql`${table.id} = 1`),
  ],
);

export const coverSettings = pgTable(
  "cover_settings",
  {
    id: integer("id").primaryKey().default(1),
    candidateLimit: integer("candidate_limit").default(8).notNull(),
    tmdbResultScanLimit: integer("tmdb_result_scan_limit").default(3).notNull(),
    coverMaxBytes: integer("cover_max_bytes").default(5242880).notNull(),
    providerResponseMaxMib: integer("provider_response_max_mib").default(5).notNull(),
    providerRequestTimeoutMs: integer("provider_request_timeout_ms").default(15000).notNull(),
    ...timestamps(),
  },
  (table) => [
    check("cover_settings_singleton_id_check", sql`${table.id} = 1`),
    check("cover_settings_candidate_limit_check", sql`${table.candidateLimit} >= 1`),
    check("cover_settings_tmdb_scan_limit_check", sql`${table.tmdbResultScanLimit} >= 1`),
    check("cover_settings_cover_max_bytes_check", sql`${table.coverMaxBytes} >= 1`),
    check("cover_settings_provider_response_max_mib_check", sql`${table.providerResponseMaxMib} between 1 and 16`),
    check(
      "cover_settings_provider_request_timeout_ms_check",
      sql`${table.providerRequestTimeoutMs} between 1000 and 120000`,
    ),
  ],
);

export const archiveSettings = pgTable(
  "archive_settings",
  {
    id: integer("id").primaryKey().default(1),
    maxTitleAliases: integer("max_title_aliases").default(3).notNull(),
    maxFranchiseDepth: integer("max_franchise_depth").default(3).notNull(),
    tagPublicationThreshold: integer("tag_publication_threshold").default(3).notNull(),
    dailyDossierMinAverageScore: integer("daily_dossier_min_average_score")
      .default(6)
      .notNull(),
    dailyDossierMinRatingsCount: integer("daily_dossier_min_ratings_count").default(0).notNull(),
    recentlyViewedHistoryLimit: integer("recently_viewed_history_limit").default(50).notNull(),
    recentlyViewedTtlDays: integer("recently_viewed_ttl_days").default(90).notNull(),
    topArchiveMinAverageScore: integer("top_archive_min_average_score").default(0).notNull(),
    topArchiveMinRatingsCount: integer("top_archive_min_ratings_count").default(1).notNull(),
    exportRetentionDays: integer("export_retention_days").default(7).notNull(),
    mediaAutoModerationMode: text("media_auto_moderation_mode").default("off").notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check("archive_settings_singleton_id_check", sql`${table.id} = 1`),
    check(
      "archive_settings_max_title_aliases_check",
      sql`${table.maxTitleAliases} between 1 and 10`,
    ),
    check("archive_settings_tag_publication_threshold_check", sql`${table.tagPublicationThreshold} >= 1`),
    check("archive_settings_max_franchise_depth_check", sql`${table.maxFranchiseDepth} between 2 and 5`),
    check(
      "archive_settings_daily_dossier_min_average_score_check",
      sql`${table.dailyDossierMinAverageScore} between 0 and 10`,
    ),
    check(
      "archive_settings_daily_dossier_min_ratings_count_check",
      sql`${table.dailyDossierMinRatingsCount} between 0 and 1000`,
    ),
    check("archive_settings_recently_viewed_history_limit_check", sql`${table.recentlyViewedHistoryLimit} between 1 and 500`),
    check("archive_settings_recently_viewed_ttl_days_check", sql`${table.recentlyViewedTtlDays} between 1 and 365`),
    check("archive_settings_top_archive_min_average_score_check", sql`${table.topArchiveMinAverageScore} between 0 and 10`),
    check("archive_settings_top_archive_min_ratings_count_check", sql`${table.topArchiveMinRatingsCount} between 0 and 1000`),
    check("archive_settings_export_retention_days_check", sql`${table.exportRetentionDays} between 1 and 90`),
    check("archive_settings_media_auto_moderation_mode_check", sql`${table.mediaAutoModerationMode} in ('off', 'shadow', 'enforce')`),
  ],
);

export const providerSettings = pgTable(
  "provider_settings",
  {
    mediaType: text("media_type")
      .notNull()
      .references(() => mediaTypes.code),
    providerCode: text("provider_code").notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    titleSearchMode: text("title_search_mode").default("parallel").notNull(),
    coverSearchEnabled: boolean("cover_search_enabled").default(true).notNull(),
    priority: integer("priority").default(100).notNull(),
    ...timestamps(),
  },
  (table) => [
    primaryKey({
      columns: [table.mediaType, table.providerCode],
      name: "provider_settings_pk",
    }),
    check("provider_settings_priority_check", sql`${table.priority} >= 1`),
    check(
      "provider_settings_title_search_mode_check",
      sql`${table.titleSearchMode} in ('parallel', 'fallback', 'off')`,
    ),
  ],
);

export const providerCredentials = pgTable(
  "provider_credentials",
  {
    purpose: text("purpose").default("content").notNull(),
    providerCode: text("provider_code").notNull(),
    encryptedPayload: text("encrypted_payload").notNull(),
    keyHint: text("key_hint").notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check("provider_credentials_purpose_check", sql`${table.purpose} IN ('content', 'auth')`),
    primaryKey({
      columns: [table.purpose, table.providerCode],
      name: "provider_credentials_pk",
    }),
  ],
);

export const authProviderSettings = pgTable("auth_provider_settings", {
  providerCode: text("provider_code").primaryKey(),
  enabled: boolean("enabled").default(false).notNull(),
  revision: uuid("revision").defaultRandom().notNull(),
  updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  ...timestamps(),
});

export const providerRateLimits = pgTable(
  "provider_rate_limits",
  {
    providerCode: text("provider_code").notNull(),
    searchesPerDay: integer("searches_per_day").default(1000).notNull(),
    backgroundRequestsPerDay: integer("background_requests_per_day").default(300).notNull(),
    backgroundRequestsPerSecond: integer("background_requests_per_second").default(1).notNull(),
    httpIntervalSeconds: integer("http_interval_seconds").default(10).notNull(),
    ...timestamps(),
  },
  (table) => [
    primaryKey({
      columns: [table.providerCode],
      name: "provider_rate_limits_pk",
    }),
    check("provider_rate_limits_http_interval_seconds_check", sql`${table.httpIntervalSeconds} between 2 and 3600`),
    check("provider_rate_limits_searches_per_day_check", sql`${table.searchesPerDay} >= 1`),
    check("provider_rate_limits_background_per_day_check", sql`${table.backgroundRequestsPerDay} between 0 and 100000`),
    check("provider_rate_limits_background_per_second_check", sql`${table.backgroundRequestsPerSecond} between 0 and 1000`),
  ],
);

export const providerImageSettings = pgTable("provider_image_settings", {
  providerCode: text("provider_code").primaryKey(),
  proxyImagesEnabled: boolean("proxy_images_enabled").default(false).notNull(),
  updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
    onDelete: "set null",
  }),
  ...timestamps(),
}, (table) => [
  check("provider_image_settings_code_check", sql`btrim(${table.providerCode}) <> ''`),
]);

export const aiProviderSettings = pgTable(
  "ai_provider_settings",
  {
    providerCode: text("provider_code").primaryKey(),
    enabled: boolean("enabled").default(false).notNull(),
    defaultModelId: text("default_model_id"),
    settings: jsonb("settings").$type<Record<string, unknown>>().default({}).notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check("ai_provider_settings_code_check", sql`btrim(${table.providerCode}) <> ''`),
  ],
);

export const aiProviderCredentials = pgTable(
  "ai_provider_credentials",
  {
    providerCode: text("provider_code").primaryKey(),
    encryptedPayload: text("encrypted_payload").notNull(),
    keyHint: text("key_hint").notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check("ai_provider_credentials_code_check", sql`btrim(${table.providerCode}) <> ''`),
  ],
);

export const aiScenarioProfiles = pgTable(
  "ai_scenario_profiles",
  {
    id: serial("id").primaryKey(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    providerCode: text("provider_code").notNull(),
    modelId: text("model_id"),
    instruction: text("instruction"),
    parameters: jsonb("parameters").$type<Record<string, unknown>>().default({}).notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
    enabled: boolean("enabled").default(false).notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("ai_scenario_profiles_key_unique").on(table.key),
    check("ai_scenario_profiles_key_check", sql`btrim(${table.key}) <> ''`),
    check("ai_scenario_profiles_provider_code_check", sql`btrim(${table.providerCode}) <> ''`),
  ],
);

export const aiCallLogs = pgTable(
  "ai_call_logs",
  {
    id: serial("id").primaryKey(),
    scenarioProfileId: integer("scenario_profile_id").references(() => aiScenarioProfiles.id, {
      onDelete: "set null",
    }),
    profileKey: text("profile_key").notNull(),
    providerCode: text("provider_code"),
    modelId: text("model_id"),
    status: text("status").notNull(),
    latencyMs: integer("latency_ms").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    providerRequestId: text("provider_request_id"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ai_call_logs_created_at_idx").on(table.createdAt),
    index("ai_call_logs_profile_created_at_idx").on(table.profileKey, table.createdAt),
    index("ai_call_logs_status_created_at_idx").on(table.status, table.createdAt),
    check("ai_call_logs_status_check", sql`${table.status} in ('success', 'failure')`),
    check("ai_call_logs_latency_check", sql`${table.latencyMs} >= 0`),
    check("ai_call_logs_input_tokens_check", sql`${table.inputTokens} is null or ${table.inputTokens} >= 0`),
    check("ai_call_logs_output_tokens_check", sql`${table.outputTokens} is null or ${table.outputTokens} >= 0`),
    check(
      "ai_call_logs_error_code_check",
      sql`${table.errorCode} is null or ${table.errorCode} in ('configuration', 'authentication', 'rate-limit', 'timeout', 'provider-unavailable', 'invalid-response')`,
    ),
  ],
);

export const authors = pgTable("authors", {
  id: serial("id").primaryKey(),
  mergedIntoAuthorId: integer("merged_into_author_id").references((): AnyPgColumn => authors.id, { onDelete: "restrict" }),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  avatarObjectKey: text("avatar_object_key"),
  nameSourceIdentityId: integer("name_source_identity_id").references((): AnyPgColumn => authorAuthIdentities.id, { onDelete: "set null" }),
  avatarSourceIdentityId: integer("avatar_source_identity_id").references((): AnyPgColumn => authorAuthIdentities.id, { onDelete: "set null" }),
  avatarVersion: integer("avatar_version").notNull().default(0),
  isSystem: boolean("is_system").default(false).notNull(),
  // Настройка временно убрана из кабинета автора; у всех пользователей на проде true.
  // Поле и проверки видимости сохранены для возможного возвращения настройки.
  isDiscoverable: boolean("is_discoverable").default(true).notNull(),
  accessProfileId: integer("access_profile_id")
    .notNull()
    .references(() => authorAccessProfiles.id),
  blockedAt: timestamp("blocked_at", { withTimezone: true }),
  blockedByAdminId: integer("blocked_by_admin_id").references(() => adminUsers.id, {
    onDelete: "set null",
  }),
  ...timestamps(),
}, (table) => [
  index("authors_merged_into_author_idx").on(table.mergedIntoAuthorId),
  check("authors_merge_not_self", sql`${table.mergedIntoAuthorId} is null or ${table.mergedIntoAuthorId} <> ${table.id}`),
  index("authors_access_profile_id_idx").on(table.accessProfileId),
  index("authors_name_source_identity_id_idx").on(table.nameSourceIdentityId),
  index("authors_avatar_source_identity_id_idx").on(table.avatarSourceIdentityId),
  uniqueIndex("authors_avatar_object_key_unique")
    .on(table.avatarObjectKey)
    .where(sql`${table.avatarObjectKey} is not null`),
  index("authors_name_search_idx").using("gin", normalizedSearchIndexSql(table.name)),
]);

export const authorFriendships = pgTable(
  "author_friendships",
  {
    id: serial("id").primaryKey(),
    firstAuthorId: integer("first_author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    secondAuthorId: integer("second_author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    requestedByAuthorId: integer("requested_by_author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    status: friendshipStatusEnum("status").default("pending").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    unique("author_friendships_pair_unique").on(table.firstAuthorId, table.secondAuthorId),
    index("author_friendships_first_status_idx").on(table.firstAuthorId, table.status),
    index("author_friendships_second_status_idx").on(table.secondAuthorId, table.status),
    index("author_friendships_requester_status_idx").on(table.requestedByAuthorId, table.status),
    check("author_friendships_canonical_pair_check", sql`${table.firstAuthorId} < ${table.secondAuthorId}`),
    check(
      "author_friendships_requester_member_check",
      sql`${table.requestedByAuthorId} in (${table.firstAuthorId}, ${table.secondAuthorId})`,
    ),
    check(
      "author_friendships_accepted_at_check",
      sql`(${table.status} = 'accepted' and ${table.acceptedAt} is not null) or (${table.status} = 'pending' and ${table.acceptedAt} is null)`,
    ),
  ],
);

export const authorMediaTypeSettings = pgTable(
  "author_media_type_settings",
  {
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    mediaTypeId: integer("media_type_id")
      .notNull()
      .references(() => mediaTypes.id, { onDelete: "cascade" }),
    isEnabled: boolean("is_enabled").notNull(),
    ...timestamps(),
  },
  (table) => [
    primaryKey({
      columns: [table.authorId, table.mediaTypeId],
      name: "author_media_type_settings_pk",
    }),
  ],
);

export const authorArchiveExplorationSettings = pgTable(
  "author_archive_exploration_settings",
  {
    authorId: integer("author_id")
      .primaryKey()
      .references(() => authors.id, { onDelete: "cascade" }),
    autoShowEnabled: boolean("auto_show_enabled").default(true).notNull(),
    lastAutoShownAt: timestamp("last_auto_shown_at", { withTimezone: true }),
    onboardingStep: integer("onboarding_step").default(10).notNull(),
    ...timestamps(),
  },
  (table) => [
    check(
      "author_archive_exploration_settings_onboarding_step_check",
      sql`${table.onboardingStep} between 10 and 100`,
    ),
  ],
);

export const authorAccessProfileMediaTypes = pgTable(
  "author_access_profile_media_types",
  {
    accessProfileId: integer("access_profile_id")
      .notNull()
      .references(() => authorAccessProfiles.id, { onDelete: "cascade" }),
    mediaTypeId: integer("media_type_id")
      .notNull()
      .references(() => mediaTypes.id, { onDelete: "cascade" }),
    ...timestamps(),
  },
  (table) => [
    primaryKey({
      columns: [table.accessProfileId, table.mediaTypeId],
      name: "author_access_profile_media_types_pk",
    }),
  ],
);

export const adminUsers = pgTable("admin_users", {
  id: serial("id").primaryKey(),
  login: text("login").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  sessionInvalidatedAt: timestamp("session_invalidated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  ...timestamps(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

export const editorialDocuments = pgTable("editorial_documents", {
  id: serial("id").primaryKey(),
  kind: editorialDocumentKindEnum("kind").notNull(),
  ...timestamps(),
});

export const editorialCollections = pgTable(
  "editorial_collections",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id").references(() => authors.id, { onDelete: "restrict" }),
    reviewStatus: text("review_status").$type<"draft" | "pending" | "rejected" | "approved">().notNull().default("draft"),
    reviewReason: text("review_reason"),
    version: integer("version").notNull().default(1),
    documentId: integer("document_id")
      .notNull()
      .unique()
      .references(() => editorialDocuments.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description"),
    coverObjectKey: text("cover_object_key"),
    publicationStatus: publicationStatusEnum("publication_status")
      .default("private")
      .notNull(),
    createdByAdminId: integer("created_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    index("collections_author_created_idx").on(table.authorId, table.createdAt.desc(), table.id.desc()),
    index("collections_queue_idx").on(table.reviewStatus, table.updatedAt, table.id),
    index("collections_cover_idx").on(table.coverObjectKey),
    index("collections_title_search_idx").using("gin", normalizedSearchIndexSql(table.title)),
    check("collections_workflow_check", sql`${table.version} > 0 AND ${table.reviewStatus} in ('draft','pending','rejected','approved')
      AND (${table.authorId} IS NULL OR (${table.publicationStatus} = 'published') = (${table.reviewStatus} = 'approved'))`),
    index("editorial_collections_feed_created_idx").on(sql`${table.createdAt} desc`, sql`${table.id} desc`).where(sql`${table.publicationStatus}='published'`),
    index("editorial_collections_publication_updated_idx").on(
      table.publicationStatus,
      table.updatedAt,
    ),
    check("editorial_collections_title_check", sql`btrim(${table.title}) <> ''`),
    check("editorial_collections_slug_check", sql`btrim(${table.slug}) <> ''`),
    check(
      "editorial_collections_description_length_check",
      sql`${table.description} is null or char_length(${table.description}) <= 10000`,
    ),
    check(
      "editorial_collections_publication_status_check",
      sql`${table.publicationStatus} in ('private', 'published')`,
    ),
  ],
);

export const adminActivityLogs = pgTable(
  "admin_activity_logs",
  {
    id: serial("id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    actorType: text("actor_type").notNull(),
    adminUserId: integer("admin_user_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    authorId: integer("author_id").references(() => authors.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: integer("entity_id"),
    entityLabel: text("entity_label"),
    status: text("status").notNull(),
    severity: text("severity").default("info").notNull(),
    message: text("message"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
  },
  (table) => [
    index("admin_activity_logs_created_at_idx").on(table.createdAt),
    index("admin_activity_logs_actor_admin_idx").on(table.actorType, table.adminUserId),
    index("admin_activity_logs_actor_author_idx").on(table.actorType, table.authorId),
    index("admin_activity_logs_entity_idx").on(table.entityType, table.entityId),
    index("admin_activity_logs_action_idx").on(table.action),
    index("admin_activity_logs_severity_idx").on(table.severity),
    check(
      "admin_activity_logs_severity_check",
      sql`${table.severity} in ('info', 'warning', 'critical')`,
    ),
  ],
);

export const bugReports = pgTable(
  "bug_reports",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "restrict" }),
    description: text("description").notNull(),
    url: text("url").notNull(),
    entityType: text("entity_type").$type<BugReportEntityType>(),
    entityId: text("entity_id"),
    status: text("status").$type<BugReportStatus>().default("new").notNull(),
    clientContext: jsonb("client_context").$type<BugReportClientContext | null>(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByAdminId: integer("resolved_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    index("bug_reports_status_created_at_idx").on(table.status, table.createdAt),
    index("bug_reports_author_id_idx").on(table.authorId),
    index("bug_reports_author_confirmed_at_idx")
      .on(table.authorId, table.confirmedAt)
      .where(sql`${table.confirmedAt} is not null`),
    check(
      "bug_reports_description_check",
      sql`char_length(btrim(${table.description})) between 1 and 2000`,
    ),
    check(
      "bug_reports_url_check",
      sql`char_length(${table.url}) between 1 and 2048 and left(${table.url}, 1) = '/' and left(${table.url}, 2) <> '//'`,
    ),
    check(
      "bug_reports_entity_pair_check",
      sql`(${table.entityType} is null) = (${table.entityId} is null)`,
    ),
    check(
      "bug_reports_entity_type_check",
      sql`${table.entityType} is null or ${table.entityType} in (${sql.join(
        BUG_REPORT_ENTITY_TYPES.map(schemaStringLiteral),
        sql`, `,
      )})`,
    ),
    check(
      "bug_reports_entity_id_check",
      sql`${table.entityId} is null or btrim(${table.entityId}) <> ''`,
    ),
    check(
      "bug_reports_status_check",
      sql`${table.status} in (${sql.join(BUG_REPORT_STATUSES.map(schemaStringLiteral), sql`, `)})`,
    ),
    check(
      "bug_reports_confirmed_at_check",
      sql`(${table.status} in ('confirmed', 'fixed')) = (${table.confirmedAt} is not null)`,
    ),
    check(
      "bug_reports_resolution_check",
      sql`((${table.status} in ('fixed', 'rejected')) = (${table.resolvedAt} is not null)) and (${table.status} in ('fixed', 'rejected') or ${table.resolvedByAdminId} is null)`,
    ),
  ],
);

export const authorAccessTokens = pgTable(
  "author_access_tokens",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id),
    tokenHash: text("token_hash").notNull().unique(),
    label: text("label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    createdByAdminId: integer("created_by_admin_id")
      .notNull()
      .references(() => adminUsers.id),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    index("author_access_tokens_author_id_idx").on(table.authorId),
  ],
);

export const authorAccounts = pgTable(
  "author_accounts",
  {
    authorId: integer("author_id")
      .primaryKey()
      .references(() => authors.id, { onDelete: "cascade" }),
    login: text("login").notNull(),
    normalizedLogin: text("normalized_login").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    status: text("status").notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByAdminId: integer("approved_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    rejectedByAdminId: integer("rejected_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check(
      "author_accounts_status_check",
      sql`${table.status} in ('pending_email', 'pending_approval', 'active', 'rejected')`,
    ),
  ],
);

export const authorEmails = pgTable(
  "author_emails",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    normalizedEmail: text("normalized_email").notNull().unique(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    isPrimary: boolean("is_primary").default(false).notNull(),
    ...timestamps(),
  },
  (table) => [
    index("author_emails_author_id_idx").on(table.authorId),
    uniqueIndex("author_emails_primary_author_idx")
      .on(table.authorId)
      .where(sql`${table.isPrimary} = true`),
  ],
);

export const authorAuthIdentities = pgTable(
  "author_auth_identities",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerSubject: text("provider_subject").notNull(),
    displayValue: text("display_value"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    index("author_auth_identities_author_id_idx").on(table.authorId),
    unique("author_auth_identities_author_provider_unique").on(table.authorId, table.provider),
    unique("author_auth_identities_provider_subject_unique").on(
      table.provider,
      table.providerSubject,
    ),
  ],
);

export const authorAuthChallenges = pgTable(
  "author_auth_challenges",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    emailId: integer("email_id").references(() => authorEmails.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("author_auth_challenges_author_id_idx").on(table.authorId),
    index("author_auth_challenges_purpose_idx").on(table.purpose),
    index("author_auth_challenges_token_hash_idx").on(table.tokenHash),
    index("author_auth_challenges_expires_at_idx").on(table.expiresAt),
    check(
      "author_auth_challenges_purpose_check",
      sql`${table.purpose} in ('verify_email', 'reset_password', 'change_email')`,
    ),
  ],
);

export const authorSessions = pgTable(
  "author_sessions",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    authMethod: text("auth_method").notNull(),
    identityId: integer("identity_id").references(() => authorAuthIdentities.id, { onDelete: "set null" }),
    provider: text("provider"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
  },
  (table) => [
    index("author_sessions_author_id_idx").on(table.authorId),
    index("author_sessions_identity_id_idx").on(table.identityId),
    index("author_sessions_expires_at_idx").on(table.expiresAt),
    check(
      "author_sessions_auth_method_check",
      sql`${table.authMethod} in ('password', 'access_token', 'telegram', 'external')`,
    ),
  ],
);

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: serial("id").primaryKey(),
    template: text("template").notNull(),
    recipient: text("recipient").notNull(),
    encryptedPayload: text("encrypted_payload").notNull(),
    leaseToken: text("lease_token"),
    status: text("status").default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    lastError: text("last_error"),
    ...timestamps(),
  },
  (table) => [
    index("email_outbox_delivery_idx").on(table.status, table.nextAttemptAt),
    index("email_outbox_sending_lease_idx").on(table.updatedAt, table.id).where(sql`${table.status} = 'sending'`),
    index("email_outbox_status_created_id_idx").on(table.status, table.createdAt, table.id),
    index("email_outbox_created_id_idx").on(table.createdAt, table.id),
    check(
      "email_outbox_template_check",
      sql`${table.template} in ('verify_email', 'reset_password', 'email_changed', 'registration_approved', 'registration_rejected')`,
    ),
    check(
      "email_outbox_status_check",
      sql`${table.status} in ('pending', 'sending', 'sent', 'failed')`,
    ),
    check("email_outbox_attempts_check", sql`${table.attempts} >= 0`),
  ],
);

export const emailAutomationSettings = pgTable(
  "email_automation_settings",
  {
    id: integer("id").primaryKey().default(1),
    deliveryBatchSize: integer("delivery_batch_size").default(10).notNull(),
    deliveryMaxAttempts: integer("delivery_max_attempts").default(5).notNull(),
    retryBaseSeconds: integer("retry_base_seconds").default(120).notNull(),
    retryMaxSeconds: integer("retry_max_seconds").default(3600).notNull(),
    challengeRetentionHours: integer("challenge_retention_hours").default(24).notNull(),
    sessionRetentionDays: integer("session_retention_days").default(7).notNull(),
    staleRegistrationDays: integer("stale_registration_days").default(7).notNull(),
    sentOutboxRetentionDays: integer("sent_outbox_retention_days").default(30).notNull(),
    failedOutboxRetentionDays: integer("failed_outbox_retention_days").default(30).notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (table) => [
    check("email_automation_settings_singleton_id_check", sql`${table.id} = 1`),
    check("email_automation_delivery_batch_check", sql`${table.deliveryBatchSize} between 1 and 50`),
    check("email_automation_delivery_attempts_check", sql`${table.deliveryMaxAttempts} between 1 and 20`),
    check("email_automation_retry_base_check", sql`${table.retryBaseSeconds} between 60 and 86400`),
    check("email_automation_retry_max_check", sql`${table.retryMaxSeconds} between ${table.retryBaseSeconds} and 604800`),
    check("email_automation_challenge_retention_check", sql`${table.challengeRetentionHours} between 1 and 720`),
    check("email_automation_session_retention_check", sql`${table.sessionRetentionDays} between 1 and 365`),
    check("email_automation_registration_retention_check", sql`${table.staleRegistrationDays} between 1 and 90`),
    check("email_automation_sent_retention_check", sql`${table.sentOutboxRetentionDays} between 1 and 365`),
    check("email_automation_failed_retention_check", sql`${table.failedOutboxRetentionDays} between 7 and 730`),
  ],
);

export const emailDeliverySettings = pgTable(
  "email_delivery_settings",
  {
    id: integer("id").primaryKey().default(1),
    provider: text("provider").default("resend").notNull(),
    enabled: boolean("enabled").default(false).notNull(),
    encryptedApiKey: text("encrypted_api_key").notNull(),
    apiKeyHint: text("api_key_hint").notNull(),
    fromName: text("from_name").notNull(),
    fromEmail: text("from_email").notNull(),
    replyTo: text("reply_to"),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (table) => [
    check("email_delivery_settings_singleton_id_check", sql`${table.id} = 1`),
    check("email_delivery_settings_provider_check", sql`${table.provider} = 'resend'`),
  ],
);

export const jobs = pgTable(
  "jobs",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    options: jsonb("options").$type<Record<string, unknown>>().default({}).notNull(),
    cronExpression: text("cron_expression").notNull(),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    maxAttempts: integer("max_attempts").default(3).notNull(),
    timeoutSeconds: integer("timeout_seconds").default(300).notNull(),
    retryBaseSeconds: integer("retry_base_seconds").default(60).notNull(),
    retryMaxSeconds: integer("retry_max_seconds").default(3600).notNull(),
    historyRetentionDays: integer("history_retention_days").default(30).notNull(),
    ...timestamps(),
  },
  (table) => [
    index("jobs_scheduler_idx").on(table.enabled, table.nextRunAt),
    check("jobs_code_check", sql`btrim(${table.code}) <> ''`),
    check("jobs_type_check", sql`btrim(${table.type}) <> ''`),
    check("jobs_max_attempts_check", sql`${table.maxAttempts} >= 1`),
    check("jobs_timeout_seconds_check", sql`${table.timeoutSeconds} >= 1`),
    check("jobs_retry_base_seconds_check", sql`${table.retryBaseSeconds} >= 1`),
    check("jobs_retry_max_seconds_check", sql`${table.retryMaxSeconds} >= ${table.retryBaseSeconds}`),
    check("jobs_history_retention_days_check", sql`${table.historyRetentionDays} between 1 and 365`),
  ],
);

export const jobRuns = pgTable(
  "job_runs",
  {
    id: serial("id").primaryKey(),
    jobId: integer("job_id").references(() => jobs.id, { onDelete: "set null" }),
    retryOfRunId: integer("retry_of_run_id").references((): AnyPgColumn => jobRuns.id, {
      onDelete: "set null",
    }),
    createdByAdminId: integer("created_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    type: text("type").notNull(),
    queue: text("queue").$type<JobQueue>(),
    priority: integer("priority").$type<JobPriority>(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    source: text("source").notNull(),
    status: text("status").default("queued").notNull(),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").notNull(),
    timeoutSeconds: integer("timeout_seconds").notNull(),
    retryBaseSeconds: integer("retry_base_seconds").notNull(),
    retryMaxSeconds: integer("retry_max_seconds").notNull(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    lockToken: text("lock_token"),
    lockExpiresAt: timestamp("lock_expires_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("job_runs_collection_import_active_author_idx").on(sql`(${table.payload}->>'authorId')`).where(sql`${table.type} = 'collection-import.kinopoisk' and ${table.status} in ('queued','running')`),
    index("job_runs_collection_import_queued_idx").on(table.id).where(sql`${table.type} = 'collection-import.kinopoisk' and ${table.status} = 'queued'`),
    index("job_runs_current_idx").on(sql`${table.status} desc`, table.createdAt, table.id).where(sql`${table.status} in ('queued','running')`),
    index("job_runs_journal_active_idx").on(sql`(case when ${table.status} in ('queued','running') then 0 else 1 end)`, sql`${table.createdAt} desc`, sql`${table.id} desc`),
    index("job_runs_platform_catalogue_idx").on(table.id).where(sql`${table.type}='media.platform-logos-sync' and ${table.payload}->'checkpoint'->>'stage'='complete'`),
    uniqueIndex("job_runs_platform_logos_active_idx").on(table.type).where(sql`${table.type} = 'media.platform-logos-sync' and ${table.status} in ('queued','running')`),
    uniqueIndex("job_runs_creator_name_localization_active_unique").on(table.type).where(sql`${table.type} = 'media.creator-name-localization' and ${table.status} in ('queued','running')`),
    index("job_runs_queue_priority_available_idx").on(table.queue, table.priority, table.availableAt, table.id).where(sql`${table.status} = 'queued'`),
    index("job_runs_queue_available_idx").on(table.queue, table.availableAt, table.id).where(sql`${table.status} = 'queued'`),
    uniqueIndex("job_runs_tmdb_season_episodes_active_unique").on(table.jobId).where(sql`${table.type} = 'media.tmdb-season-episodes' and ${table.jobId} is not null and ${table.status} in ('queued','running')`),
    uniqueIndex("job_runs_musicbrainz_tracklists_active_unique").on(table.jobId).where(sql`${table.type} = 'media.musicbrainz-tracklists' and ${table.jobId} is not null and ${table.status} in ('queued','running')`),
    check("job_runs_scheduling_check", sql`(${table.queue} is null and ${table.priority} is null and ${table.status} not in ('queued','running')) or (${table.queue} is not null and ${table.queue} in ('critical','interactive','background') and ${table.priority} is not null and ${table.priority} in (0,1,2))`),
    index("job_runs_recovery_idx").on(table.lockExpiresAt).where(sql`${table.status} = 'running'`),
    index("job_runs_job_created_idx").on(table.jobId, table.createdAt),
    index("job_runs_job_finished_idx").on(table.jobId, table.finishedAt),
    index("job_runs_retry_of_run_id_idx").on(table.retryOfRunId),
    index("job_runs_type_created_idx").on(table.type, table.createdAt),
    uniqueIndex("job_runs_scheduled_job_occurrence_unique")
      .on(table.jobId, table.scheduledFor)
      .where(sql`${table.source} = 'schedule'`),
    uniqueIndex("job_runs_editorial_summary_active_unique")
      .on(sql`(${table.payload}->>'mediaItemId')`)
      .where(sql`${table.type} = 'media.editorial-summary-generate' and ${table.status} in ('queued', 'running')`),
    uniqueIndex("job_runs_automoderation_active_unique")
      .on(sql`(${table.payload}->>'checkId')`)
      .where(sql`${table.type} = 'moderation.auto-check' and ${table.status} in ('queued', 'running')`),
    uniqueIndex("job_runs_reputation_initialize_active_unique")
      .on(table.type)
      .where(sql`${table.type} = 'reputation.initialize' and ${table.status} in ('queued', 'running')`),
    uniqueIndex("job_runs_anime_shikimori_backfill_active_unique")
      .on(table.type)
      .where(sql`${table.type} = 'media.anime-shikimori-backfill' and ${table.status} in ('queued', 'running')`),
    uniqueIndex("job_runs_genre_request_apply_active_unique")
      .on(sql`(${table.payload}->>'requestId')`)
      .where(sql`${table.type} = 'media.genre-request-apply' and ${table.status} in ('queued', 'running')`),
    uniqueIndex("job_runs_platform_request_apply_active_unique").on(sql`(${table.payload}->>'requestId')`).where(sql`${table.type} = 'media.platform-request-apply' and ${table.status} in ('queued', 'running')`),
    uniqueIndex("job_runs_creator_image_fill_active_unique").on(sql`(${table.payload}->>'creatorId')`, sql`(${table.payload}->>'bindingFingerprint')`).where(sql`${table.type} = 'media.creator-image-fill' and ${table.status} in ('queued', 'running')`),
    uniqueIndex("job_runs_creator_request_apply_active_unique").on(sql`(${table.payload}->>'requestId')`).where(sql`${table.type} = 'media.creator-request-apply' and ${table.status} in ('queued', 'running')`),
    check("job_runs_type_check", sql`btrim(${table.type}) <> ''`),
    check("job_runs_source_check", sql`${table.source} in (${sql.join(JOB_RUN_SOURCES.map(schemaStringLiteral), sql`, `)})`),
    check("job_runs_status_check", sql`${table.status} in (${sql.join(JOB_RUN_STATUSES.map(schemaStringLiteral), sql`, `)})`),
    check("job_runs_attempts_check", sql`${table.attempts} >= 0 and ${table.attempts} <= ${table.maxAttempts}`),
    check("job_runs_max_attempts_check", sql`${table.maxAttempts} >= 1`),
    check("job_runs_timeout_seconds_check", sql`${table.timeoutSeconds} >= 1`),
    check("job_runs_retry_base_seconds_check", sql`${table.retryBaseSeconds} >= 1`),
    check("job_runs_retry_max_seconds_check", sql`${table.retryMaxSeconds} >= ${table.retryBaseSeconds}`),
  ],
);

export const adminExports = pgTable(
  "admin_exports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    createdByAdminId: integer("created_by_admin_id").notNull().references(() => adminUsers.id, { onDelete: "restrict" }),
    entityType: text("entity_type").notNull(),
    status: text("status").default("queued").notNull(),
    fields: jsonb("fields").$type<string[]>().notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>().default({}).notNull(),
    sort: text("sort").notNull(),
    rowCount: integer("row_count"),
    fileSize: bigint("file_size", { mode: "number" }),
    objectKey: text("object_key"),
    errorMessage: text("error_message"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    index("admin_exports_created_at_idx").on(table.createdAt),
    index("admin_exports_owner_created_idx").on(table.createdByAdminId, table.createdAt),
    index("admin_exports_status_expires_idx").on(table.status, table.expiresAt),
    check("admin_exports_entity_type_check", sql`${table.entityType} in ('media_items', 'series', 'database_dump')`),
    check("admin_exports_status_check", sql`${table.status} in ('queued', 'running', 'ready', 'failed', 'expired')`),
    check("admin_exports_row_count_check", sql`${table.rowCount} is null or ${table.rowCount} >= 0`),
    check("admin_exports_file_size_check", sql`${table.fileSize} is null or ${table.fileSize} >= 0`),
  ],
);

export const domainEvents = pgTable(
  "domain_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: text("type").notNull(),
    schemaVersion: integer("schema_version").default(1).notNull(),
    actorAuthorId: integer("actor_author_id").references(() => authors.id, {
      onDelete: "set null",
    }),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("domain_events_type_occurred_at_idx").on(table.type, table.occurredAt),
    index("domain_events_author_registration_idx").on(table.aggregateId)
      .where(sql`${table.type} = 'author.registration.submitted' and ${table.aggregateType} = 'author'`),
    index("domain_events_actor_occurred_at_idx").on(table.actorAuthorId, table.occurredAt),
    check("domain_events_type_check", sql`btrim(${table.type}) <> ''`),
    check("domain_events_schema_version_check", sql`${table.schemaVersion} >= 1`),
    check("domain_events_aggregate_type_check", sql`btrim(${table.aggregateType}) <> ''`),
    check("domain_events_aggregate_id_check", sql`btrim(${table.aggregateId}) <> ''`),
  ],
);

export const domainEventOutbox = pgTable(
  "domain_event_outbox",
  {
    eventId: uuid("event_id")
      .primaryKey()
      .references(() => domainEvents.id, { onDelete: "cascade" }),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps(),
  },
  (table) => [
    index("domain_event_outbox_pending_idx")
      .on(table.nextAttemptAt, table.eventId)
      .where(sql`${table.dispatchedAt} is null`),
  ],
);

export const domainEventConsumptions = pgTable(
  "domain_event_consumptions",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => domainEvents.id, { onDelete: "cascade" }),
    consumerKey: text("consumer_key").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.consumerKey] }),
    check("domain_event_consumptions_consumer_key_check", sql`btrim(${table.consumerKey}) <> ''`),
  ],
);

export const levelSettings = pgTable("level_settings", {
  id: integer("id").primaryKey().default(1),
  status: text("status").$type<ReputationSystemStatus>().default("disabled").notNull(),
  enabledAt: timestamp("enabled_at", { withTimezone: true }),
  maxLockedLevel: integer("max_locked_level").default(0).notNull(),
  updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  ...timestamps(),
}, (table) => [
  check("level_settings_singleton_id_check", sql`${table.id} = 1`),
  check("level_settings_status_check", sql`${table.status} in ('disabled', 'initializing', 'enabled')`),
  check("level_settings_max_locked_level_check", sql`${table.maxLockedLevel} >= 0`),
]);

export const xpActionRules = pgTable("xp_action_rules", {
  actionCode: text("action_code").$type<ReputationActionCode>().primaryKey(),
  xp: integer("xp").notNull(),
  displayOrder: integer("display_order").notNull(),
  ...timestamps(),
}, (table) => [
  check("xp_action_rules_code_check", sql`btrim(${table.actionCode}) <> ''`),
  check("xp_action_rules_known_code_check", sql`${table.actionCode} in (${sql.join(REPUTATION_ACTION_CODES.map(schemaStringLiteral), sql`, `)})`),
  check("xp_action_rules_xp_check", sql`${table.xp} >= 0`),
  check("xp_action_rules_display_order_check", sql`${table.displayOrder} >= 0`),
]);

export const levelThresholds = pgTable("level_thresholds", {
  level: integer("level").primaryKey(),
  name: text("name").notNull(),
  xpThreshold: integer("xp_threshold").notNull().unique(),
  ...timestamps(),
}, (table) => [
  check("level_thresholds_level_check", sql`${table.level} >= 1`),
  check("level_thresholds_name_check", sql`char_length(btrim(${table.name})) between 1 and 80`),
  check("level_thresholds_xp_check", sql`${table.xpThreshold} >= 0`),
]);

export const trustSettings = pgTable("trust_settings", {
  id: integer("id").primaryKey().default(1),
  minimumLevel: integer("minimum_level").default(5).notNull(),
  minimumTrustPoints: integer("minimum_trust_points").default(5).notNull(),
  minimumApprovalRatePercent: integer("minimum_approval_rate_percent").default(90).notNull(),
  minimumHistoryDays: integer("minimum_history_days").default(14).notNull(),
  autoPromotionEnabled: boolean("auto_promotion_enabled").default(true).notNull(),
  updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  ...timestamps(),
}, (table) => [
  check("trust_settings_singleton_id_check", sql`${table.id} = 1`),
  check("trust_settings_minimum_level_check", sql`${table.minimumLevel} >= 1`),
  check("trust_settings_minimum_trust_points_check", sql`${table.minimumTrustPoints} >= 1`),
  check("trust_settings_minimum_approval_rate_check", sql`${table.minimumApprovalRatePercent} between 0 and 100`),
  check("trust_settings_minimum_history_days_check", sql`${table.minimumHistoryDays} >= 0`),
]);

export const trustActionRules = pgTable("trust_action_rules", {
  actionCode: text("action_code").$type<ReputationActionCode>().primaryKey(),
  trustPoints: integer("trust_points").notNull(),
  countsTowardTrust: boolean("counts_toward_trust").default(false).notNull(),
  displayOrder: integer("display_order").notNull(),
  ...timestamps(),
}, (table) => [
  check("trust_action_rules_code_check", sql`btrim(${table.actionCode}) <> ''`),
  check("trust_action_rules_known_code_check", sql`${table.actionCode} in (${sql.join(REPUTATION_ACTION_CODES.map(schemaStringLiteral), sql`, `)})`),
  check("trust_action_rules_points_check", sql`${table.trustPoints} >= 1`),
  check("trust_action_rules_display_order_check", sql`${table.displayOrder} >= 0`),
]);

export const authorProgress = pgTable("author_progress", {
  authorId: integer("author_id").primaryKey().references(() => authors.id, { onDelete: "cascade" }),
  xpTotal: integer("xp_total").default(0).notNull(),
  currentLevel: integer("current_level").default(1).notNull(),
  maxAchievedLevel: integer("max_achieved_level").default(1).notNull(),
  initializedAt: timestamp("initialized_at", { withTimezone: true }).defaultNow().notNull(),
  ...timestamps(),
}, (table) => [
  index("author_progress_level_author_idx").on(table.currentLevel, table.authorId),
  check("author_progress_xp_check", sql`${table.xpTotal} >= 0`),
  check("author_progress_level_check", sql`${table.currentLevel} >= 1 and ${table.maxAchievedLevel} >= ${table.currentLevel}`),
]);

export const authorTrust = pgTable("author_trust", {
  authorId: integer("author_id").primaryKey().references(() => authors.id, { onDelete: "cascade" }),
  trustPoints: integer("trust_points").default(0).notNull(),
  successfulOutcomes: integer("successful_outcomes").default(0).notNull(),
  rejectedOutcomes: integer("rejected_outcomes").default(0).notNull(),
  firstQualifyingActionAt: timestamp("first_qualifying_action_at", { withTimezone: true }),
  autoTrustedAt: timestamp("auto_trusted_at", { withTimezone: true }),
  autoTrustSuppressedAt: timestamp("auto_trust_suppressed_at", { withTimezone: true }),
  ...timestamps(),
}, (table) => [
  index("author_trust_points_author_idx").on(table.trustPoints, table.authorId),
  check("author_trust_non_negative_check", sql`${table.trustPoints} >= 0 and ${table.successfulOutcomes} >= 0 and ${table.rejectedOutcomes} >= 0`),
]);

export const authorActionLedger = pgTable("author_action_ledger", {
  id: serial("id").primaryKey(),
  authorId: integer("author_id").notNull().references(() => authors.id, { onDelete: "cascade" }),
  actionCode: text("action_code").$type<ReputationActionCode>().notNull(),
  entryKind: text("entry_kind").$type<"reward" | "outcome">().notNull(),
  sourceType: text("source_type").notNull(),
  sourceKey: text("source_key").notNull(),
  sourceEventId: uuid("source_event_id").references(() => domainEvents.id, { onDelete: "set null" }),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  rewardKey: text("reward_key"),
  xpDelta: integer("xp_delta").default(0).notNull(),
  trustDelta: integer("trust_delta").default(0).notNull(),
  outcome: text("outcome").$type<ReputationOutcome>(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("author_action_ledger_author_occurred_idx").on(table.authorId, table.occurredAt, table.id),
  index("author_action_ledger_source_idx").on(table.sourceType, table.sourceKey),
  index("author_action_ledger_source_event_idx").on(table.sourceEventId),
  uniqueIndex("author_action_ledger_reward_unique").on(table.rewardKey).where(sql`${table.entryKind} = 'reward'`),
  check("author_action_ledger_action_code_check", sql`btrim(${table.actionCode}) <> ''`),
  check("author_action_ledger_source_check", sql`btrim(${table.sourceType}) <> '' and btrim(${table.sourceKey}) <> '' and btrim(${table.idempotencyKey}) <> ''`),
  check("author_action_ledger_delta_check", sql`${table.xpDelta} >= 0 and ${table.trustDelta} >= 0`),
  check("author_action_ledger_entry_kind_check", sql`${table.entryKind} in ('reward', 'outcome')`),
  check("author_action_ledger_entry_shape_check", sql`(${table.entryKind} = 'reward' and ${table.rewardKey} is not null and ${table.outcome} is null) or (${table.entryKind} = 'outcome' and ${table.rewardKey} is null and ${table.xpDelta} = 0 and ${table.trustDelta} = 0 and ${table.outcome} is not null)`),
  check("author_action_ledger_outcome_check", sql`${table.outcome} is null or ${table.outcome} in ('published', 'approved', 'rejected')`),
]);

export const automoderationChecks = pgTable(
  "automoderation_checks",
  {
    id: serial("id").primaryKey(),
    sourceEventId: uuid("source_event_id")
      .notNull()
      .references(() => domainEvents.id, { onDelete: "cascade" }),
    subjectType: text("subject_type").notNull(),
    subjectKey: text("subject_key").notNull(),
    subjectRevision: integer("subject_revision").notNull(),
    policyCode: text("policy_code").notNull(),
    policyVersion: integer("policy_version").notNull(),
    mode: text("mode").notNull(),
    status: text("status").default("pending").notNull(),
    decision: text("decision"),
    reasonCodes: jsonb("reason_codes").$type<string[]>().default([]).notNull(),
    inputFingerprint: text("input_fingerprint").notNull(),
    checkResults: jsonb("check_results").$type<Record<string, unknown>>().default({}).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    autoApprovedAt: timestamp("auto_approved_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("automoderation_checks_source_event_unique").on(table.sourceEventId),
    uniqueIndex("automoderation_checks_subject_revision_unique").on(
      table.subjectType,
      table.subjectKey,
      table.subjectRevision,
    ),
    index("automoderation_checks_pending_idx")
      .on(table.status, table.createdAt)
      .where(sql`${table.status} in ('pending', 'running')`),
    check("automoderation_checks_subject_type_check", sql`btrim(${table.subjectType}) <> ''`),
    check("automoderation_checks_subject_key_check", sql`btrim(${table.subjectKey}) <> ''`),
    check("automoderation_checks_subject_revision_check", sql`${table.subjectRevision} >= 1`),
    check("automoderation_checks_policy_code_check", sql`btrim(${table.policyCode}) <> ''`),
    check("automoderation_checks_policy_version_check", sql`${table.policyVersion} >= 1`),
    check("automoderation_checks_mode_check", sql`${table.mode} in ('shadow', 'enforce')`),
    check("automoderation_checks_status_check", sql`${table.status} in ('pending', 'running', 'completed', 'stale')`),
    check("automoderation_checks_decision_check", sql`${table.decision} is null or ${table.decision} in ('AUTO_APPROVE', 'NEEDS_REVIEW')`),
  ],
);

export const notificationTransportOutbox = pgTable(
  "notification_transport_outbox",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => domainEvents.id, { onDelete: "cascade" }),
    transport: text("transport").notNull(),
    recipient: text("recipient").notNull(),
    status: text("status").default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
    leaseToken: uuid("lease_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    lastError: text("last_error"),
    ...timestamps(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.transport, table.recipient] }),
    index("notification_transport_outbox_delivery_idx")
      .on(table.status, table.nextAttemptAt)
      .where(sql`${table.status} in ('pending', 'sending')`),
    check(
      "notification_transport_outbox_status_check",
      sql`${table.status} in ('pending', 'sending', 'delivered', 'failed')`,
    ),
    check("notification_transport_outbox_attempts_check", sql`${table.attempts} >= 0`),
    check("notification_transport_outbox_transport_check", sql`${table.transport} in ('telegram')`),
    check("notification_transport_outbox_recipient_check", sql`btrim(${table.recipient}) <> ''`),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    recipientType: text("recipient_type").notNull(),
    recipientId: integer("recipient_id").notNull(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("notifications_recipient_created_at_idx").on(
      table.recipientType,
      table.recipientId,
      table.createdAt,
    ),
    index("notifications_recipient_unread_idx")
      .on(table.recipientType, table.recipientId)
      .where(sql`${table.readAt} is null`),
    check(
      "notifications_recipient_type_check",
      sql`${table.recipientType} in ('admin', 'author')`,
    ),
    check("notifications_type_check", sql`btrim(${table.type}) <> ''`),
    check("notifications_title_check", sql`btrim(${table.title}) <> ''`),
    check("notifications_body_check", sql`btrim(${table.body}) <> ''`),
    check("notifications_entity_type_check", sql`btrim(${table.entityType}) <> ''`),
    check("notifications_entity_id_check", sql`btrim(${table.entityId}) <> ''`),
  ],
);

export const notificationTransportSettings = pgTable(
  "notification_transport_settings",
  {
    code: text("code").primaryKey(),
    enabled: boolean("enabled").default(false).notNull(),
    encryptedPayload: text("encrypted_payload"),
    keyHint: text("key_hint"),
    chatIds: jsonb("chat_ids").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check("notification_transport_settings_code_check", sql`${table.code} in (${schemaStringLiteral(TELEGRAM_TRANSPORT_CODE)})`),
    check("notification_transport_settings_code_trim_check", sql`btrim(${table.code}) <> ''`),
  ],
);

export const notificationTransportRoutes = pgTable(
  "notification_transport_routes",
  {
    code: text("code").primaryKey(),
    transportCodes: jsonb("transport_codes").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check(
      "notification_transport_routes_code_check",
      sql`${table.code} in (${sql.join(
        EXTERNAL_NOTIFICATION_ROUTE_CODES.map(schemaStringLiteral),
        sql`, `,
      )})`,
    ),
    check("notification_transport_routes_code_trim_check", sql`btrim(${table.code}) <> ''`),
  ],
);

export const achievements = pgTable(
  "achievements",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    mechanic: text("mechanic").notNull(),
    params: jsonb("params").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    showWhenLocked: boolean("show_when_locked").default(true).notNull(),
    displayOrder: integer("display_order").default(0).notNull(),
    ...timestamps(),
  },
  (table) => [
    check("achievements_code_check", sql`btrim(${table.code}) <> ''`),
    check("achievements_name_check", sql`btrim(${table.name}) <> ''`),
    check("achievements_description_check", sql`${table.description} is null or btrim(${table.description}) <> ''`),
    check("achievements_mechanic_check", sql`btrim(${table.mechanic}) <> ''`),
  ],
);

export const achievementLevels = pgTable(
  "achievement_levels",
  {
    id: serial("id").primaryKey(),
    achievementId: integer("achievement_id").notNull().references(() => achievements.id, { onDelete: "cascade" }),
    level: integer("level").notNull(),
    threshold: integer("threshold").notNull(),
    name: text("name"),
    description: text("description"),
    imageObjectKey: text("image_object_key"),
    rarity: text("rarity").$type<AchievementRarity>().default(DEFAULT_ACHIEVEMENT_RARITY).notNull(),
    showcaseBackgroundImageObjectKey: text("showcase_background_image_object_key"),
    ...timestamps(),
  },
  (table) => [
    unique("achievement_levels_achievement_level_unique").on(table.achievementId, table.level),
    unique("achievement_levels_achievement_threshold_unique").on(table.achievementId, table.threshold),
    index("achievement_levels_achievement_id_idx").on(table.achievementId),
    check("achievement_levels_level_check", sql`${table.level} > 0`),
    check("achievement_levels_threshold_check", sql`${table.threshold} > 0`),
    check("achievement_levels_name_check", sql`${table.name} is null or btrim(${table.name}) <> ''`),
    check("achievement_levels_description_check", sql`${table.description} is null or btrim(${table.description}) <> ''`),
    check(
      "achievement_levels_rarity_check",
      sql`${table.rarity} in (${sql.join(ACHIEVEMENT_RARITIES.map(schemaStringLiteral), sql`, `)})`,
    ),
  ],
);

export const userAchievements = pgTable(
  "user_achievements",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    achievementLevelId: integer("achievement_level_id")
      .notNull()
      .references(() => achievementLevels.id, { onDelete: "restrict" }),
    sourceEventId: uuid("source_event_id").references(() => domainEvents.id, {
      onDelete: "set null",
    }),
    awardGroupId: uuid("award_group_id").notNull(),
    awardedAt: timestamp("awarded_at", { withTimezone: true }).defaultNow().notNull(),
    announcedAt: timestamp("announced_at", { withTimezone: true }),
  },
  (table) => [
    unique("user_achievements_author_achievement_level_unique").on(
      table.authorId,
      table.achievementLevelId,
    ),
    index("user_achievements_author_awarded_at_idx").on(table.authorId, table.awardedAt, table.id),
    index("user_achievements_pending_announcement_idx")
      .on(table.authorId, table.awardGroupId, table.awardedAt)
      .where(sql`${table.announcedAt} is null`),
  ],
);

export const achievementSettings = pgTable(
  "achievement_settings",
  {
    id: integer("id").primaryKey().default(1),
    lockedImageObjectKey: text("locked_image_object_key"),
    defaultShowcaseBackgroundImageObjectKey: text("default_showcase_background_image_object_key"),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check("achievement_settings_singleton_id_check", sql`${table.id} = 1`),
    check(
      "achievement_settings_locked_image_object_key_check",
      sql`${table.lockedImageObjectKey} is null or btrim(${table.lockedImageObjectKey}) <> ''`,
    ),
    check(
      "achievement_settings_default_showcase_background_image_object_key_check",
      sql`${table.defaultShowcaseBackgroundImageObjectKey} is null or btrim(${table.defaultShowcaseBackgroundImageObjectKey}) <> ''`,
    ),
  ],
);

export const collectionSettings = pgTable("collection_settings", {
  id: integer("id").primaryKey().default(1),
  maxBlocks: integer("max_blocks").default(300).notNull(),
  maxEntries: integer("max_entries").default(200).notNull(),
  updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  ...timestamps(),
}, (table) => [
  check("collection_settings_singleton_id_check", sql`${table.id} = 1`),
  check("collection_settings_max_blocks_check", sql`${table.maxBlocks} > 0`),
  check("collection_settings_max_entries_check", sql`${table.maxEntries} > 0`),
]);

export const toastSettings = pgTable(
  "toast_settings",
  {
    id: integer("id").primaryKey().default(1),
    siteDurationSeconds: integer("site_duration_seconds").default(5).notNull(),
    adminDurationSeconds: integer("admin_duration_seconds").default(5).notNull(),
    updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    check("toast_settings_singleton_id_check", sql`${table.id} = 1`),
    check("toast_settings_site_duration_check", sql`${table.siteDurationSeconds} between 1 and 60`),
    check("toast_settings_admin_duration_check", sql`${table.adminDurationSeconds} between 1 and 60`),
  ],
);

export const mediaCarriers = pgTable(
  "media_carriers",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    ...timestamps(),
  },
  (table) => [
    index("media_carriers_name_search_idx").using("gin", normalizedSearchIndexSql(table.name)),
    index("media_carriers_description_search_idx").using("gin", normalizedSearchIndexSql(table.description)),
    index("media_carriers_code_search_idx").using("gin", normalizedSearchIndexSql(table.code)),
  ],
);

export const mediaCarrierMediaTypes = pgTable(
  "media_carrier_media_types",
  {
    mediaCarrierId: integer("media_carrier_id")
      .notNull()
      .references(() => mediaCarriers.id, { onDelete: "cascade" }),
    mediaType: text("media_type")
      .notNull()
      .references(() => mediaTypes.code),
  },
  (table) => [
    primaryKey({
      columns: [table.mediaCarrierId, table.mediaType],
      name: "media_carrier_media_types_pk",
    }),
    index("media_carrier_media_types_media_type_idx").on(table.mediaType),
  ],
);

export const mediaItems = pgTable(
  "media_items",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    legacyImportCode: text("legacy_import_code").unique(),
    title: text("title").notNull(),
    originalTitle: text("original_title"),
    description: text("description"),
    mediaType: text("media_type")
      .notNull()
      .references(() => mediaTypes.code),
    mediaCarrierId: integer("media_carrier_id").references(() => mediaCarriers.id),
    releaseYear: integer("release_year"),
    coverUrl: text("cover_url"),
    coverThumbUrl: text("cover_thumb_url"),
    coverThumbAttemptedAt: timestamp("cover_thumb_attempted_at", { withTimezone: true }),
    metadataSearchDisabled: boolean("metadata_search_disabled").notNull().default(false),
    metadataAttemptedAt: timestamp("metadata_attempted_at", { withTimezone: true }),
    shikimoriEnrichmentAttemptedAt: timestamp("shikimori_enrichment_attempted_at", {
      withTimezone: true,
    }),
    metadataIssueCode: text("metadata_issue_code"),
    coverSourceProvider: text("cover_source_provider"),
    coverSourceExternalId: text("cover_source_external_id"),
    coverSourcePageUrl: text("cover_source_page_url"),
    coverImageType: text("cover_image_type").$type<CoverImageType>().notNull().default("cover"),
    coverAttribution: jsonb("cover_attribution").$type<CoverAttribution>(),
    authorCreationRequestId: text("author_creation_request_id"),
    createdByAuthorId: integer("created_by_author_id").references(() => authors.id),
    publicationStatus: publicationStatusEnum("publication_status")
      .default(PUBLISHED_PUBLICATION_STATUS)
      .notNull(),
    moderationRevision: integer("moderation_revision").default(0).notNull(),
    ...timestamps(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedByAdminId: integer("reviewed_by_admin_id").references(() => adminUsers.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    adminNote: text("admin_note"),
    ...timestamps(),
  },
  (table) => [
    check("media_items_cover_image_type_check", sql`${table.coverImageType} in ('cover', 'logo', 'photo')`),
    index("media_items_shikimori_pending_idx").on(table.mediaType, table.id).where(sql`${table.shikimoriEnrichmentAttemptedAt} is null`),
    index("media_items_feed_author_created_idx").on(table.createdByAuthorId, sql`${table.createdAt} desc`, sql`${table.id} desc`).where(sql`${table.publicationStatus}='published'`),
    index("media_items_feed_created_idx").on(sql`${table.createdAt} desc`, sql`${table.id} desc`).where(sql`${table.publicationStatus}='published'`),
    index("media_items_publication_status_idx").on(table.publicationStatus),
    index("media_items_media_type_idx").on(table.mediaType),
    index("media_items_release_year_idx").on(table.releaseYear),
    index("media_items_title_idx").on(table.title),
    index("media_items_title_search_idx").using("gin", normalizedSearchIndexSql(table.title)),
    index("media_items_original_title_search_idx").using("gin", normalizedSearchIndexSql(table.originalTitle)),
    index("media_items_code_search_idx").using("gin", normalizedSearchIndexSql(table.code)),
    index("media_items_created_by_author_id_idx").on(table.createdByAuthorId),
    index("media_items_cover_thumb_attempted_at_idx").on(table.coverThumbAttemptedAt),
    index("media_items_metadata_attempted_at_idx").on(table.metadataAttemptedAt),
    check(
      "media_items_metadata_issue_code_check",
      sql`${table.metadataIssueCode} is null or ${table.metadataIssueCode} in (${sql.join(Object.keys(METADATA_ISSUE_LABELS).map(schemaStringLiteral), sql`, `)})`,
    ),
    check("media_items_moderation_revision_check", sql`${table.moderationRevision} >= 0`),
    uniqueIndex("media_items_author_creation_request_id_unique_idx").on(
      table.createdByAuthorId,
      table.authorCreationRequestId,
    ),
    index("media_items_media_carrier_id_idx").on(table.mediaCarrierId),
  ],
);

export const editorialDocumentBlocks = pgTable(
  "editorial_document_blocks",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id")
      .notNull()
      .references(() => editorialDocuments.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    blockType: editorialDocumentBlockTypeEnum("block_type").notNull(),
    mediaItemId: integer("media_item_id")
      .references(() => mediaItems.id, { onDelete: "restrict" }),
    title: text("title"),
    content: text("content"),
    ...timestamps(),
  },
  (table) => [
    unique("editorial_document_blocks_position_unique").on(
      table.documentId,
      table.position,
    ),
    index("editorial_document_blocks_document_position_idx").on(table.documentId, table.position),
    index("editorial_document_blocks_media_item_id_idx").on(table.mediaItemId),
    uniqueIndex("editorial_document_blocks_document_media_unique")
      .on(table.documentId, table.mediaItemId)
      .where(sql`${table.blockType} = 'media'`),
    check("editorial_document_blocks_position_check", sql`${table.position} >= 0`),
    check(
      "editorial_document_blocks_shape_check",
      sql`(
        ${table.title} is null and (
        (${table.blockType} = 'media' and ${table.mediaItemId} is not null and (${table.content} is null or char_length(${table.content}) <= 1000))
        or (${table.blockType} = 'heading' and ${table.mediaItemId} is null and ${table.content} is not null and char_length(btrim(${table.content})) between 1 and 200)
        or (${table.blockType} = 'text' and ${table.mediaItemId} is null and ${table.content} is not null and char_length(btrim(${table.content})) between 1 and 5000)
        )
      ) or (
        ${table.blockType}::text = 'entry_group' and ${table.mediaItemId} is null
        and (${table.title} is null or char_length(${table.title}) <= 200)
        and (${table.content} is null or char_length(${table.content}) <= 5000)
      )`,
    ),
  ],
);

export const editorialDocumentBlockItems = pgTable(
  "editorial_document_block_items",
  {
    blockId: integer("block_id").notNull().references(() => editorialDocumentBlocks.id, { onDelete: "cascade" }),
    mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.blockId, table.mediaItemId] }),
    unique("editorial_document_block_items_position_unique").on(table.blockId, table.position),
    index("editorial_document_block_items_media_item_id_idx").on(table.mediaItemId),
    check("editorial_document_block_items_position_check", sql`${table.position} >= 0`),
  ],
);

export const quizzes = pgTable(
  "quizzes",
  {
    id: serial("id").primaryKey(),
    type: text("type").$type<"classic" | "mosaic" | "guess-all">().default("classic").notNull(),
    configVersion: integer("config_version").default(1).notNull(),
    config: jsonb("config").$type<{ seed: number } | { showTotal: boolean }>(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    question: text("question"),
    comment: text("comment"),
    imageObjectKey: text("image_object_key"),
    answerMediaItemId: integer("answer_media_item_id")
      .references(() => mediaItems.id, { onDelete: "restrict" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    attemptLimit: integer("attempt_limit").default(3).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    ...timestamps(),
  },
  (table) => [
    check("quizzes_type_check", sql`${table.type} in ('classic', 'mosaic', 'guess-all')`),
    check("quizzes_answer_kind_check", sql`(${table.type} = 'guess-all') = (${table.answerMediaItemId} is null)`),
    check("quizzes_config_check", sql`${table.configVersion} = 1 and ((${table.type} = 'guess-all' and ${table.config} is not null and ${table.config} ? 'showTotal' and jsonb_typeof(${table.config}->'showTotal') = 'boolean') or (${table.type} = 'classic' and ${table.config} is null) or (${table.type} = 'mosaic' and ${table.config} is not null and ${table.config} ? 'seed' and jsonb_typeof(${table.config}->'seed') = 'number' and (${table.config}->>'seed')::numeric between 0 and 4294967295 and (${table.config}->>'seed')::numeric = trunc((${table.config}->>'seed')::numeric) and ${table.imageObjectKey} is not null and ${table.attemptLimit} between 1 and 10))`),
    index("quizzes_answer_media_item_id_idx").on(table.answerMediaItemId),
    index("quizzes_active_idx").on(table.enabled, table.startsAt, table.endsAt),
    check("quizzes_period_check", sql`${table.startsAt} < ${table.endsAt}`),
    check("quizzes_attempt_limit_check", sql`case when ${table.type} = 'guess-all' then ${table.attemptLimit} >= 2 else ${table.attemptLimit} between 1 and 10 end`),
    check("quizzes_comment_length_check", sql`${table.comment} is null or char_length(${table.comment}) <= 2000`),
    check(
      "quizzes_content_check",
      sql`nullif(btrim(${table.question}), '') is not null or ${table.imageObjectKey} is not null`,
    ),
  ],
);

export const quizQuestionTemplates = pgTable(
  "quiz_question_templates",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    question: text("question").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("quiz_question_templates_name_unique").on(table.name),
    check("quiz_question_templates_name_check", sql`btrim(${table.name}) <> ''`),
    check("quiz_question_templates_question_check", sql`btrim(${table.question}) <> ''`),
  ],
);

export const quizMediaTypes = pgTable(
  "quiz_media_types",
  {
    quizId: integer("quiz_id").notNull().references(() => quizzes.id, { onDelete: "cascade" }),
    mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  },
  (table) => [
    primaryKey({ columns: [table.quizId, table.mediaType], name: "quiz_media_types_pk" }),
    index("quiz_media_types_media_type_idx").on(table.mediaType),
  ],
);

export const quizParticipants = pgTable(
  "quiz_participants",
  {
    quizId: integer("quiz_id").notNull().references(() => quizzes.id, { onDelete: "cascade" }),
    authorId: integer("author_id").notNull().references(() => authors.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
    attemptsRemaining: integer("attempts_remaining").notNull(),
    mechanicState: jsonb("mechanic_state").$type<import("@/lib/quizzes/mosaic").MosaicState | import("@/lib/quizzes/mechanics").GuessAllState>(),
    revision: integer("revision").default(0).notNull(),
    awardedPoints: integer("awarded_points"),
    bonusPoints: integer("bonus_points").default(0).notNull(),
    bonusReceivedAt: timestamp("bonus_received_at", { withTimezone: true }),
    bonusLastRollAt: timestamp("bonus_last_roll_at", { withTimezone: true }),
    outcome: text("outcome"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.quizId, table.authorId], name: "quiz_participants_pk" }),
    index("quiz_pending_guess_all_idx").on(table.quizId, table.authorId)
      .where(sql`${table.outcome} is null and ${table.mechanicState} ? 'points'`),
    index("quiz_participants_author_id_idx").on(table.authorId),
    check("quiz_participants_revision_check", sql`${table.revision} >= 0`),
    check("quiz_participants_bonus_check", sql`${table.bonusPoints} in (0, 1) and (${table.bonusPoints} = 1) = (${table.bonusReceivedAt} is not null)`),
    check("quiz_participants_awarded_points_check", sql`${table.awardedPoints} is null or (${table.awardedPoints} >= 0 and (coalesce(${table.mechanicState} ? 'points', false) or ${table.awardedPoints} <= 10 + ${table.bonusPoints}))`),
    check("quiz_participants_attempts_remaining_check", sql`${table.attemptsRemaining} >= 0`),
    check("quiz_participants_outcome_check", sql`${table.outcome} is null or ${table.outcome} in ('correct', 'exhausted', 'partial')`),
    check("quiz_participants_completion_check", sql`(${table.outcome} is null and ${table.completedAt} is null) or (${table.outcome} is not null and ${table.completedAt} is not null)`),
    check("quiz_participants_attempt_state_check", sql`case when coalesce(${table.mechanicState} ? 'points', false) then ${table.attemptsRemaining} = 0 and (${table.outcome} is null or ${table.outcome} in ('correct','partial')) else (${table.outcome} is null and ${table.attemptsRemaining} > 0) or ${table.outcome} = 'correct' or (${table.outcome} = 'exhausted' and ${table.attemptsRemaining} = 0) end`),
  ],
);

export const mediaItemTitleAliases = pgTable(
  "media_item_title_aliases",
  {
    id: serial("id").primaryKey(),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    value: text("value").notNull(),
  },
  (table) => [
    uniqueIndex("media_item_title_aliases_media_item_value_lower_unique_idx").on(
      table.mediaItemId,
      sql`lower(${table.value})`,
    ),
    index("media_item_title_aliases_media_item_id_idx").on(table.mediaItemId),
    index("media_item_title_aliases_value_search_idx").using(
      "gin",
      normalizedSearchIndexSql(table.value),
    ),
  ],
);

export const tags = pgTable("tags", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
}, (table) => [
  uniqueIndex("tags_normalized_title_unique").on(normalizeSearchSql(table.title)),
  index("tags_title_search_idx").using("gin", normalizedSearchIndexSql(table.title)),
  check("tags_title_check", sql`char_length(btrim(${table.title})) between 1 and 80`),
]);

export const newYearQuoteTags = pgTable("new_year_quote_tags", {
  tagId: integer("tag_id").primaryKey().references(() => tags.id, { onDelete: "cascade" }),
});

export const mediaItemQuotes = pgTable("media_item_quotes", {
  id: serial("id").primaryKey(),
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  attribution: text("attribution"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("media_item_quotes_item_id_idx").on(table.mediaItemId, table.id),
  check("media_item_quotes_text_check", sql`btrim(${table.text}) <> ''`),
]);

export const mediaItemTags = pgTable("media_item_tags", {
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  tagId: integer("tag_id").notNull().references(() => tags.id, { onDelete: "restrict" }),
  authorId: integer("author_id").notNull().references(() => authors.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.mediaItemId, table.tagId, table.authorId] }),
  index("media_item_tags_tag_media_author_idx").on(table.tagId, table.mediaItemId, table.authorId),
  index("media_item_tags_author_idx").on(table.authorId, table.createdAt),
]);

export const genres = pgTable("genres", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  replacementFranchiseId: integer("replacement_franchise_id").references(() => franchises.id, { onDelete: "set null" }),
  replacementTagId: integer("replacement_tag_id").references(() => tags.id, { onDelete: "restrict" }),
  ...timestamps(),
}, (table) => [
  index("genres_replacement_franchise_id_idx").on(table.replacementFranchiseId),
  index("genres_replacement_tag_id_idx").on(table.replacementTagId),
  check("genres_single_replacement_check", sql`${table.replacementFranchiseId} is null or ${table.replacementTagId} is null`),
  check("genres_slug_check", sql`btrim(${table.slug}) <> ''`),
  check("genres_name_check", sql`btrim(${table.name}) <> ''`),
]);

export const mediaItemGenres = pgTable("media_item_genres", {
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  genreId: integer("genre_id").notNull().references(() => genres.id, { onDelete: "restrict" }),
  provider: text("provider"),
  isManual: boolean("is_manual").notNull().default(false),
  ...timestamps(),
}, (table) => [
  primaryKey({ columns: [table.mediaItemId, table.genreId] }),
  index("media_item_genres_genre_id_idx").on(table.genreId),
  check("media_item_genres_source_check", sql`${table.provider} is not null or ${table.isManual}`),
  check("media_item_genres_provider_check", sql`${table.provider} is null or btrim(${table.provider}) <> ''`),
]);

export const providerGenreMappings = pgTable("provider_genre_mappings", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalGenreId: text("external_genre_id"),
  externalGenreName: text("external_genre_name").notNull(),
  normalizedExternalGenreName: text("normalized_external_genre_name").notNull(),
  genreId: integer("genre_id").notNull().references(() => genres.id, { onDelete: "restrict" }),
  ...timestamps(),
}, (table) => [
  index("provider_genre_mappings_genre_id_idx").on(table.genreId),
  uniqueIndex("provider_genre_mappings_name_unique_idx").on(table.provider, table.mediaType, table.normalizedExternalGenreName, table.genreId),
  uniqueIndex("provider_genre_mappings_id_unique_idx").on(table.provider, table.mediaType, table.externalGenreId, table.genreId).where(sql`${table.externalGenreId} is not null`),
  check("provider_genre_mappings_provider_check", sql`btrim(${table.provider}) <> ''`),
  check("provider_genre_mappings_name_check", sql`btrim(${table.externalGenreName}) <> ''`),
  check("provider_genre_mappings_normalized_name_check", sql`btrim(${table.normalizedExternalGenreName}) <> ''`),
  check("provider_genre_mappings_external_id_check", sql`${table.externalGenreId} is null or btrim(${table.externalGenreId}) <> ''`),
]);

export const genreRequests = pgTable("genre_requests", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalGenreName: text("external_genre_name").notNull(),
  normalizedExternalGenreName: text("normalized_external_genre_name").notNull(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  decision: text("decision").$type<"create" | "map" | "exclude">(),
  resolvedByAdminId: integer("resolved_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  jobRunId: integer("job_run_id").references(() => jobRuns.id, { onDelete: "set null" }),
  applyStatus: text("apply_status").$type<"pending" | "applying" | "processed" | "failed">().default("pending").notNull(),
  jobError: text("job_error"),
  ...timestamps(),
}, (table) => [
  uniqueIndex("genre_requests_key_unique_idx").on(table.provider, table.mediaType, table.normalizedExternalGenreName),
  index("genre_requests_pending_idx").on(table.firstSeenAt, table.id).where(sql`${table.decision} is null`),
  index("genre_requests_job_run_id_idx").on(table.jobRunId),
  check("genre_requests_provider_check", sql`btrim(${table.provider}) <> ''`),
  check("genre_requests_name_check", sql`btrim(${table.externalGenreName}) <> '' and btrim(${table.normalizedExternalGenreName}) <> ''`),
  check("genre_requests_decision_check", sql`${table.decision} is null or ${table.decision} in ('create', 'map', 'exclude')`),
  check("genre_requests_apply_status_check", sql`${table.applyStatus} in ('pending', 'applying', 'processed', 'failed')`),
  check("genre_requests_resolution_check", sql`(${table.decision} is null and ${table.resolvedAt} is null and ${table.applyStatus} in ('pending', 'applying', 'failed')) or (${table.decision} is not null and ${table.resolvedAt} is not null and ${table.applyStatus} <> 'pending')`),
]);

export const genreRequestMediaItems = pgTable("genre_request_media_items", {
  requestId: integer("request_id").notNull().references(() => genreRequests.id, { onDelete: "cascade" }),
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  externalGenreName: text("external_genre_name").notNull(),
  externalGenreId: text("external_genre_id"),
  ...timestamps(),
}, (table) => [
  primaryKey({ columns: [table.requestId, table.mediaItemId] }),
  index("genre_request_media_items_item_idx").on(table.mediaItemId),
  check("genre_request_media_items_name_check", sql`btrim(${table.externalGenreName}) <> ''`),
  check("genre_request_media_items_external_id_check", sql`${table.externalGenreId} is null or btrim(${table.externalGenreId}) <> ''`),
]);

export const providerGenreExclusions = pgTable("provider_genre_exclusions", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalGenreName: text("external_genre_name").notNull(),
  normalizedExternalGenreName: text("normalized_external_genre_name").notNull(),
  ...timestamps(),
}, (table) => [
  uniqueIndex("provider_genre_exclusions_key_unique_idx").on(table.provider, table.mediaType, table.normalizedExternalGenreName),
  check("provider_genre_exclusions_provider_check", sql`btrim(${table.provider}) <> ''`),
  check("provider_genre_exclusions_name_check", sql`btrim(${table.externalGenreName}) <> '' and btrim(${table.normalizedExternalGenreName}) <> ''`),
]);

export const platformProviderProfiles = pgTable("platform_provider_profiles", {
  isAvailable: boolean("is_available").default(true).notNull(),
  provider: text("provider").notNull(),
  externalId: text("external_id").notNull(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  sourceUrl: text("source_url"),
  imageId: text("image_id"),
  imageUrl: text("image_url"),
  imageKey: text("image_key"),
  imageObjectKey: text("image_object_key"),
  imageContentHash: text("image_content_hash"),
  profileFetchedAt: timestamp("profile_fetched_at", { withTimezone: true }),
  imageFetchedAt: timestamp("image_fetched_at", { withTimezone: true }),
  imageError: text("image_error"),
  ...timestamps(),
}, table => [
  primaryKey({ columns: [table.provider, table.externalId] }),
  index("platform_provider_profiles_asset_idx").on(table.provider, table.imageKey).where(sql`${table.imageObjectKey} is not null and ${table.imageContentHash} is not null`),
  index("platform_provider_profiles_image_idx").on(table.imageObjectKey).where(sql`${table.imageObjectKey} is not null`),
  index("platform_provider_profiles_name_idx").on(table.provider, table.normalizedName),
  check("platform_provider_profiles_provider_check", sql`${table.provider} in ('igdb','rawg')`),
  check("platform_provider_profiles_id_check", sql`${table.externalId} ~ '^[1-9][0-9]*$'`),
]);

export const platforms = pgTable("platforms", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  logoMode: text("logo_mode").$type<"exact" | "combined">().default("exact").notNull(),
  manualLogoObjectKey: text("manual_logo_object_key"),
  manualLogoContentHash: text("manual_logo_content_hash"),
  importedLogoObjectKey: text("imported_logo_object_key"),
  importedLogoContentHash: text("imported_logo_content_hash"),
  importedLogoProvider: text("imported_logo_provider"),
  importedLogoExternalId: text("imported_logo_external_id"),
  importedLogoImageKey: text("imported_logo_image_key"),
  logoVersion: integer("logo_version").default(0).notNull(),
  ...timestamps(),
}, (table) => [
  index("platforms_manual_logo_idx").on(table.manualLogoObjectKey).where(sql`${table.manualLogoObjectKey} is not null`),
  index("platforms_imported_logo_idx").on(table.importedLogoObjectKey).where(sql`${table.importedLogoObjectKey} is not null`),
  check("platforms_logo_mode_check", sql`${table.logoMode} in ('exact','combined')`),
  check("platforms_slug_check", sql`btrim(${table.slug}) <> ''`),
  check("platforms_name_check", sql`btrim(${table.name}) <> ''`),
]);

export const mediaItemPlatforms = pgTable("media_item_platforms", {
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  platformId: integer("platform_id").notNull().references(() => platforms.id, { onDelete: "restrict" }),
  provider: text("provider"),
  isManual: boolean("is_manual").notNull().default(false),
  ...timestamps(),
}, (table) => [
  primaryKey({ columns: [table.mediaItemId, table.platformId] }),
  index("media_item_platforms_platform_id_idx").on(table.platformId),
  check("media_item_platforms_source_check", sql`${table.provider} is not null or ${table.isManual}`),
  check("media_item_platforms_provider_check", sql`${table.provider} is null or btrim(${table.provider}) <> ''`),
]);

export const providerPlatformMappings = pgTable("provider_platform_mappings", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalPlatformName: text("external_platform_name").notNull(),
  normalizedExternalPlatformName: text("normalized_external_platform_name").notNull(),
  platformId: integer("platform_id").notNull().references(() => platforms.id, { onDelete: "restrict" }),
  externalPlatformId: text("external_platform_id"),
  ...timestamps(),
}, (table) => [
  foreignKey({ columns: [table.provider, table.externalPlatformId], foreignColumns: [platformProviderProfiles.provider, platformProviderProfiles.externalId], name: "platform_mapping_external_fk" }),
  index("platform_mappings_external_idx").on(table.provider, table.externalPlatformId, table.platformId),
  index("provider_platform_mappings_platform_id_idx").on(table.platformId),
  uniqueIndex("provider_platform_mappings_name_unique_idx").on(table.provider, table.mediaType, table.normalizedExternalPlatformName, table.platformId),
  check("provider_platform_mappings_game_check", sql`${table.mediaType} = 'game'`),
  check("provider_platform_mappings_provider_check", sql`btrim(${table.provider}) <> ''`),
  check("provider_platform_mappings_name_check", sql`btrim(${table.externalPlatformName}) <> ''`),
  check("provider_platform_mappings_normalized_name_check", sql`btrim(${table.normalizedExternalPlatformName}) <> ''`),
]);

export const platformRequests = pgTable("platform_requests", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalPlatformName: text("external_platform_name").notNull(),
  normalizedExternalPlatformName: text("normalized_external_platform_name").notNull(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  decision: text("decision").$type<"create" | "map" | "exclude">(),
  resolvedByAdminId: integer("resolved_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  jobRunId: integer("job_run_id").references(() => jobRuns.id, { onDelete: "set null" }),
  applyStatus: text("apply_status").$type<"pending" | "applying" | "processed" | "failed">().default("pending").notNull(),
  jobError: text("job_error"),
  kind: text("kind").$type<"mapping" | "logo">().default("mapping").notNull(),
  targetPlatformId: integer("target_platform_id").references(() => platforms.id, { onDelete: "set null" }),
  proposalKey: text("proposal_key"),
  proposal: jsonb("proposal").$type<import("@/lib/platforms/contracts").PlatformAssetProposal>(),
  autoApproved: boolean("auto_approved").default(false).notNull(),
  autoApprovalBlocked: boolean("auto_approval_blocked").default(false).notNull(),
  superseded: boolean("superseded").default(false).notNull(),
  ...timestamps(),
}, (table) => [
  uniqueIndex("platform_requests_key_unique_idx").on(table.provider, table.mediaType, table.normalizedExternalPlatformName).where(sql`${table.kind} = 'mapping'`),
  uniqueIndex("platform_requests_proposal_unique_idx").on(table.kind, table.proposalKey).where(sql`${table.kind} <> 'mapping'`),
  index("platform_requests_target_idx").on(table.targetPlatformId, table.kind, table.id),
  index("platform_requests_logo_evidence_idx").on(table.targetPlatformId, sql`(${table.proposal}->>'provider')`, sql`(${table.proposal}->>'externalId')`, sql`(${table.proposal}->>'imageKey')`).where(sql`${table.kind}='logo' and ${table.decision}='map' and ${table.applyStatus}='processed'`),
  check("platform_requests_kind_check", sql`${table.kind} in ('mapping','logo') and (${table.kind}='mapping' or (${table.proposalKey} is not null and ${table.proposal} is not null))`),
  index("platform_requests_pending_idx").on(table.firstSeenAt, table.id).where(sql`${table.decision} is null and not ${table.superseded}`),
  index("platform_requests_job_run_id_idx").on(table.jobRunId),
  check("platform_requests_game_check", sql`${table.mediaType} = 'game'`),
  check("platform_requests_provider_check", sql`btrim(${table.provider}) <> ''`),
  check("platform_requests_name_check", sql`btrim(${table.externalPlatformName}) <> '' and btrim(${table.normalizedExternalPlatformName}) <> ''`),
  check("platform_requests_decision_check", sql`${table.decision} is null or ${table.decision} in ('create', 'map', 'exclude')`),
  check("platform_requests_apply_status_check", sql`${table.applyStatus} in ('pending', 'applying', 'processed', 'failed')`),
  check("platform_requests_resolution_check", sql`(${table.decision} is null and ${table.resolvedAt} is null and ${table.applyStatus} in ('pending', 'applying', 'failed')) or (${table.decision} is not null and ${table.resolvedAt} is not null and ${table.applyStatus} <> 'pending')`),
]);

export const platformRequestMediaItems = pgTable("platform_request_media_items", {
  requestId: integer("request_id").notNull().references(() => platformRequests.id, { onDelete: "cascade" }),
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  externalPlatformName: text("external_platform_name").notNull(),
  ...timestamps(),
}, (table) => [
  primaryKey({ columns: [table.requestId, table.mediaItemId] }),
  index("platform_request_media_items_item_idx").on(table.mediaItemId),
  check("platform_request_media_items_name_check", sql`btrim(${table.externalPlatformName}) <> ''`),
]);

export const providerPlatformExclusions = pgTable("provider_platform_exclusions", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalPlatformName: text("external_platform_name").notNull(),
  normalizedExternalPlatformName: text("normalized_external_platform_name").notNull(),
  ...timestamps(),
}, (table) => [
  uniqueIndex("provider_platform_exclusions_key_unique_idx").on(table.provider, table.mediaType, table.normalizedExternalPlatformName),
  check("provider_platform_exclusions_game_check", sql`${table.mediaType} = 'game'`),
  check("provider_platform_exclusions_provider_check", sql`btrim(${table.provider}) <> ''`),
  check("provider_platform_exclusions_name_check", sql`btrim(${table.externalPlatformName}) <> '' and btrim(${table.normalizedExternalPlatformName}) <> ''`),
]);


export const creatorTypes = pgTable("creator_types", {
  id: serial("id").primaryKey(), name: text("name").notNull(), code: text("code").notNull().unique(), ...timestamps(),
}, (t) => [check("creator_types_values_check", sql`btrim(${t.name}) <> '' and ${t.code} ~ '^[a-z][a-z0-9_]*$'`)]);
export const creatorRoles = pgTable("creator_roles", {
  id: serial("id").primaryKey(), name: text("name").notNull(), code: text("code").notNull().unique(), ...timestamps(),
}, (t) => [check("creator_roles_values_check", sql`btrim(${t.name}) <> '' and ${t.code} ~ '^[a-z][a-z0-9_]*$'`)]);
export const creators = pgTable("creators", {
  id: serial("id").primaryKey(), name: text("name").notNull(), slug: text("slug").notNull().unique(),
  originalName: text("original_name"),
  nameRu: text("name_ru"),
  nameRuSource: text("name_ru_source").$type<"ai" | "manual" | "provider">(),
  nameRuProcessed: boolean("name_ru_processed").notNull().default(false),
  birthDate: text("birth_date"),
  deathDate: text("death_date"),
  avatarObjectKey: text("avatar_object_key"),
  avatarSource: text("avatar_source").$type<"manual" | "fantlab" | "igdb" | "rawg" | "tmdb" | "anilist" | "comic-vine" | "roblox" | "musicbrainz">(),
  avatarAttribution: jsonb("avatar_attribution").$type<CoverAttribution>(),
  avatarSourceExternalId: text("avatar_source_external_id"),
  avatarSourceUrl: text("avatar_source_url"),
  avatarOriginalUrl: text("avatar_original_url"),
  avatarFetchedAt: timestamp("avatar_fetched_at", { withTimezone: true }),
  avatarContentHash: text("avatar_content_hash"),
  avatarVersion: integer("avatar_version").notNull().default(0),
  typeId: integer("type_id").notNull().references(() => creatorTypes.id, { onDelete: "restrict" }), ...timestamps(),
}, (t) => [
  check("creators_birth_date_check", sql`${t.birthDate} ~ '^[0-9]{4}(-[0-9]{2}-[0-9]{2})?$' and left(${t.birthDate}, 4) <> '0000' and (length(${t.birthDate}) = 4 or pg_input_is_valid(${t.birthDate}, 'date'))`),
  check("creators_death_date_check", sql`${t.deathDate} ~ '^[0-9]{4}(-[0-9]{2}-[0-9]{2})?$' and left(${t.deathDate}, 4) <> '0000' and (length(${t.deathDate}) = 4 or pg_input_is_valid(${t.deathDate}, 'date'))`),
  check("creators_name_ru_check", sql`(${t.nameRu} is null or (btrim(${t.nameRu}) <> '' and char_length(${t.nameRu}) <= 200)) and (${t.nameRuSource} is null or ${t.nameRuSource} in ('ai','manual','provider')) and (${t.nameRu} is null or ${t.nameRuSource} is not null)`),
  index("creators_display_name_order_idx").on(sql`coalesce(${t.nameRu}, ${t.name})`, t.id),
  index("creators_name_ru_search_idx").using("gin", normalizedSearchIndexSql(t.nameRu)),
  index("creators_name_ru_pending_idx").on(t.typeId, t.id).where(sql`${t.nameRuProcessed} = false and (${t.nameRuSource} is null or ${t.nameRuSource} = 'ai')`),
  index("creators_name_search_idx").using("gin", normalizedSearchIndexSql(t.name)),
  index("creators_original_name_search_idx").using("gin", normalizedSearchIndexSql(t.originalName)),
  index("creators_name_exact_idx").on(sql`btrim(${normalizeSearchSql(t.name)})`),
  index("creators_original_name_exact_idx").on(sql`btrim(${normalizeSearchSql(t.originalName)})`),
  index("creators_type_id_idx").on(t.typeId), check("creators_values_check", sql`btrim(${t.name}) <> '' and btrim(${t.slug}) <> ''`),
  check("creators_avatar_check", sql`(
    (${t.avatarObjectKey} is null and ${t.avatarSource} is null and ${t.avatarContentHash} is null
      and ${t.avatarSourceExternalId} is null and ${t.avatarSourceUrl} is null and ${t.avatarOriginalUrl} is null and ${t.avatarFetchedAt} is null and ${t.avatarAttribution} is null)
    or (${t.avatarObjectKey} is not null and ${t.avatarSource} is not null and ${t.avatarSource} in ('manual','fantlab','igdb','rawg','tmdb','anilist','comic-vine','roblox','musicbrainz')
      and ${t.avatarContentHash} is not null and ${t.avatarContentHash} ~ '^[0-9a-f]{64}$'
      and ${t.avatarObjectKey} ~ '^avatars/creators/[1-9][0-9]*/[0-9a-f-]{36}[.]webp$'
      and ((${t.avatarSource} = 'manual' and ${t.avatarSourceExternalId} is null and ${t.avatarSourceUrl} is null and ${t.avatarOriginalUrl} is null and ${t.avatarFetchedAt} is null and ${t.avatarAttribution} is null)
        or (${t.avatarSource} in ('fantlab','igdb','rawg','tmdb','anilist','comic-vine','roblox','musicbrainz') and ${t.avatarSourceExternalId} is not null and ((${t.avatarSource} = 'fantlab' and ${t.avatarSourceExternalId} ~ '^[1-9][0-9]*$') or (${t.avatarSource} = 'anilist' and ${t.avatarSourceExternalId} ~ '^person:[1-9][0-9]*$') or (${t.avatarSource} = 'igdb' and ${t.avatarSourceExternalId} ~ '^company:[1-9][0-9]*$') or (${t.avatarSource} = 'tmdb' and ${t.avatarSourceExternalId} ~ '^(company|network|person):[1-9][0-9]*$') or (${t.avatarSource} = 'rawg' and ${t.avatarSourceExternalId} ~ '^(developer|publisher):[1-9][0-9]*$') or (${t.avatarSource} = 'comic-vine' and ${t.avatarSourceExternalId} ~ '^(person|publisher):[1-9][0-9]*$') or (${t.avatarSource} = 'musicbrainz' and ${t.avatarSourceExternalId} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') or (${t.avatarSource} = 'roblox' and ${t.avatarSourceExternalId} ~ '^(user|group):[1-9][0-9]*$'))
          and ${t.avatarSourceUrl} is not null and ${t.avatarOriginalUrl} is not null and ${t.avatarFetchedAt} is not null)))
  ) and ${t.avatarVersion} >= 0`),
  uniqueIndex("creators_avatar_object_key_unique").on(t.avatarObjectKey).where(sql`${t.avatarObjectKey} is not null`),
]);
export const creatorFieldsFillAttempts = pgTable("creator_fields_fill_attempts", {
  creatorId: integer("creator_id").notNull().references(() => creators.id, { onDelete: "cascade" }),
  field: text("field").$type<import("@/lib/creators/fields-fill-payload").CreatorFillField>().notNull(),
  fingerprint: text("fingerprint").notNull(),
}, (t) => [
  primaryKey({ columns: [t.creatorId, t.field] }),
  check("creator_fields_fill_attempts_field_check", sql`${t.field} in ('birthDate', 'deathDate', 'foundedDate')`),
  check("creator_fields_fill_attempts_fingerprint_check", sql`${t.fingerprint} ~ '^[0-9a-f]{64}$'`),
]);
export const entryCreators = pgTable("entry_creators", {
  entryId: integer("entry_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  creatorId: integer("creator_id").notNull().references(() => creators.id, { onDelete: "restrict" }),
  roleId: integer("role_id").notNull().references(() => creatorRoles.id, { onDelete: "restrict" }),
  isManual: boolean("is_manual").notNull().default(false), ...timestamps(),
}, (t) => [primaryKey({ columns: [t.entryId, t.creatorId, t.roleId] }), index("entry_creators_creator_role_idx").on(t.creatorId, t.roleId, t.entryId), index("entry_creators_role_idx").on(t.roleId)]);
export const entrySources = pgTable("entry_sources", {
  id: serial("id").primaryKey(),
  entryId: integer("entry_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  creatorId: integer("creator_id").references(() => creators.id, { onDelete: "cascade" }),
  sourceEntryId: integer("source_entry_id").references(() => mediaItems.id, { onDelete: "cascade" }),
  sourceSeriesId: integer("source_series_id").references(() => franchises.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check("entry_sources_one_target_check", sql`num_nonnulls(${t.creatorId}, ${t.sourceEntryId}, ${t.sourceSeriesId}) = 1`),
  check("entry_sources_no_self_link_check", sql`${t.entryId} <> ${t.sourceEntryId}`),
  index("entry_sources_entry_idx").on(t.entryId),
  uniqueIndex("entry_sources_creator_entry_idx").on(t.creatorId, t.entryId).where(sql`${t.creatorId} is not null`),
  uniqueIndex("entry_sources_source_entry_idx").on(t.sourceEntryId, t.entryId).where(sql`${t.sourceEntryId} is not null`),
  uniqueIndex("entry_sources_series_entry_idx").on(t.sourceSeriesId, t.entryId).where(sql`${t.sourceSeriesId} is not null`),
]);
export const creatorRelations = pgTable("creator_relations", {
  sourceCreatorId: integer("source_creator_id").notNull().references(() => creators.id, { onDelete: "cascade" }),
  targetCreatorId: integer("target_creator_id").notNull().references(() => creators.id, { onDelete: "cascade" }),
  relationType: text("relation_type").$type<"pseudonym_of">().notNull(),
}, (t) => [primaryKey({ columns: [t.sourceCreatorId, t.targetCreatorId, t.relationType] }),
  index("creator_relations_target_idx").on(t.targetCreatorId),
  check("creator_relations_distinct_check", sql`${t.sourceCreatorId} <> ${t.targetCreatorId}`),
  check("creator_relations_type_check", sql`${t.relationType} = 'pseudonym_of'`)]);
export const entryCreatorPseudonyms = pgTable("entry_creator_pseudonyms", {
  entryId: integer("entry_id").primaryKey().references(() => mediaItems.id, { onDelete: "cascade" }),
  creatorId: integer("creator_id").notNull().references(() => creators.id, { onDelete: "restrict" }),
  roleId: integer("role_id").notNull().references(() => creatorRoles.id, { onDelete: "restrict" }),
}, (t) => [index("entry_creator_pseudonyms_creator_idx").on(t.creatorId), index("entry_creator_pseudonyms_role_idx").on(t.roleId)]);
export const providerCreatorBindings = pgTable("provider_creator_bindings", {
  active: boolean("active").notNull().default(true),
  externalCreatorName: text("external_creator_name"),
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  externalCreatorId: text("external_creator_id").notNull(),
  creatorId: integer("creator_id").notNull().references(() => creators.id, { onDelete: "restrict" }),
  ...timestamps(),
}, (t) => [
  uniqueIndex("provider_creator_bindings_identity_unique").on(t.provider, t.externalCreatorId).where(sql`${t.active}`),
  unique("provider_creator_bindings_owner_unique").on(t.id, t.creatorId, t.provider),
  index("provider_creator_bindings_creator_idx").on(t.creatorId),
  index("provider_creator_bindings_history_idx").on(t.provider, t.externalCreatorId),
  index("provider_creator_bindings_active_creator_idx").on(t.provider, t.creatorId).where(sql`${t.active}`),
  index("provider_creator_bindings_name_search_idx").using("gin", normalizedSearchIndexSql(t.externalCreatorName)).where(sql`${t.active}`),
  check("provider_creator_bindings_values_check", sql`((${t.provider} in ('fantlab','bgg') and ${t.externalCreatorId} ~ '^[1-9][0-9]*$') or (${t.provider} = 'igdb' and ${t.externalCreatorId} ~ '^company:[1-9][0-9]*$') or (${t.provider} = 'tmdb' and ${t.externalCreatorId} ~ '^(company|network|person):[1-9][0-9]*$') or (${t.provider} = 'anilist' and ${t.externalCreatorId} ~ '^(person|studio):[1-9][0-9]*$') or (${t.provider} = 'rawg' and ${t.externalCreatorId} ~ '^(developer|publisher):[1-9][0-9]*$') or (${t.provider} in ('comic-vine','mangaupdates') and ${t.externalCreatorId} ~ '^(person|publisher):[1-9][0-9]*$') or (${t.provider} = 'roblox' and ${t.externalCreatorId} ~ '^(user|group):[1-9][0-9]*$') or (${t.provider} = 'musicbrainz' and ${t.externalCreatorId} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) and (${t.provider} <> 'bgg' or ${t.externalCreatorName} is not null)`),
]);
export const providerCreatorMappings = pgTable("provider_creator_mappings", {
  bindingId: integer("binding_id"),
  id: serial("id").primaryKey(), provider: text("provider").notNull(),
  mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalCreatorName: text("external_creator_name").notNull(), normalizedExternalCreatorName: text("normalized_external_creator_name").notNull(),
  creatorId: integer("creator_id").notNull().references(() => creators.id, { onDelete: "restrict" }), ...timestamps(),
}, (t) => [uniqueIndex("provider_creator_mappings_key_unique").on(t.provider, t.mediaType, t.normalizedExternalCreatorName), index("provider_creator_mappings_creator_idx").on(t.creatorId),
  index("provider_creator_mappings_binding_idx").on(t.bindingId),
  index("provider_creator_mappings_name_creator_idx").on(t.normalizedExternalCreatorName, t.creatorId),
  index("provider_creator_mappings_name_search_idx").using("gin", normalizedSearchIndexSql(t.externalCreatorName)),
  foreignKey({ name: "provider_creator_mappings_binding_owner_fk", columns: [t.bindingId, t.creatorId, t.provider], foreignColumns: [providerCreatorBindings.id, providerCreatorBindings.creatorId, providerCreatorBindings.provider] }).onDelete("restrict"),
]);
export const creatorRequests = pgTable("creator_requests", {
  externalCreatorId: text("external_creator_id"),
  id: serial("id").primaryKey(), provider: text("provider").notNull(), mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalCreatorName: text("external_creator_name").notNull(), normalizedExternalCreatorName: text("normalized_external_creator_name").notNull(),
  decision: text("decision").$type<"create" | "map" | "exclude">(),
  resolvedByAdminId: integer("resolved_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  jobRunId: integer("job_run_id").references(() => jobRuns.id, { onDelete: "set null" }),
  applyStatus: text("apply_status").$type<"pending" | "applying" | "processed" | "failed">().default("pending").notNull(), jobError: text("job_error"),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(), lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  manuallyReopened: boolean("manually_reopened").notNull().default(false), ...timestamps(),
}, (t) => [uniqueIndex("creator_requests_key_unique").on(t.provider, t.mediaType, t.normalizedExternalCreatorName).where(sql`${t.externalCreatorId} is null`), uniqueIndex("creator_requests_identity_unique").on(t.provider, t.externalCreatorId).where(sql`${t.externalCreatorId} is not null`), check("creator_requests_identity_check", sql`${t.externalCreatorId} is null or (((${t.provider} in ('fantlab','bgg') and ${t.externalCreatorId} ~ '^[1-9][0-9]*$') or (${t.provider} = 'igdb' and ${t.externalCreatorId} ~ '^company:[1-9][0-9]*$') or (${t.provider} = 'tmdb' and ${t.externalCreatorId} ~ '^(company|network|person):[1-9][0-9]*$') or (${t.provider} = 'anilist' and ${t.externalCreatorId} ~ '^(person|studio):[1-9][0-9]*$') or (${t.provider} = 'rawg' and ${t.externalCreatorId} ~ '^(developer|publisher):[1-9][0-9]*$') or (${t.provider} in ('comic-vine','mangaupdates') and ${t.externalCreatorId} ~ '^(person|publisher):[1-9][0-9]*$') or (${t.provider} = 'roblox' and ${t.externalCreatorId} ~ '^(user|group):[1-9][0-9]*$') or (${t.provider} = 'musicbrainz' and ${t.externalCreatorId} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')))`), index("creator_requests_auto_approval_idx").on(t.id).where(sql`${t.decision} is null and ${t.manuallyReopened} = false and ${t.applyStatus}='pending'`), index("creator_requests_pending_idx").on(t.firstSeenAt, t.id).where(sql`${t.decision} is null`), index("creator_requests_seen_idx").on(t.firstSeenAt, t.id), index("creator_requests_job_idx").on(t.jobRunId), check("creator_requests_decision_check", sql`${t.decision} is null or ${t.decision} in ('create','map','exclude')`), check("creator_requests_status_check", sql`${t.applyStatus} in ('pending','applying','processed','failed')`)]);
export const creatorRequestMediaItems = pgTable("creator_request_media_items", {
  roleId: integer("role_id").notNull().references(() => creatorRoles.id, { onDelete: "restrict" }),
  requestId: integer("request_id").notNull().references(() => creatorRequests.id, { onDelete: "cascade" }),
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  externalCreatorName: text("external_creator_name").notNull(), sourcePosition: integer("source_position"), ...timestamps(),
}, (t) => [primaryKey({ columns: [t.requestId, t.mediaItemId, t.roleId] }), index("creator_request_media_items_entry_idx").on(t.mediaItemId)]);
// Search suggestions are decisions about a pair, never exclusions of a provider identity.
export const creatorLogoCandidates = pgTable("creator_logo_candidates", {
  requestId: integer("request_id").notNull().references(() => creatorRequests.id, { onDelete: "cascade" }),
  creatorId: integer("creator_id").notNull().references(() => creators.id, { onDelete: "cascade" }),
  anilistStudioId: text("anilist_studio_id").notNull(),
  decision: text("decision").$type<"map" | "reject">(),
  resolvedByAdminId: integer("resolved_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  ...timestamps(),
}, (t) => [
  primaryKey({ columns: [t.requestId, t.creatorId] }),
  index("creator_logo_candidates_creator_idx").on(t.creatorId),
  index("creator_logo_candidates_admin_idx").on(t.resolvedByAdminId),
  check("creator_logo_candidates_studio_check", sql`${t.anilistStudioId} ~ '^studio:[1-9][0-9]*$'`),
  check("creator_logo_candidates_decision_check", sql`${t.decision} is null or ${t.decision} in ('map','reject')`),
  check("creator_logo_candidates_resolution_check", sql`(${t.decision} is null) = (${t.resolvedAt} is null)`),
]);
export const providerCreatorExclusions = pgTable("provider_creator_exclusions", {
  externalCreatorId: text("external_creator_id"),
  id: serial("id").primaryKey(), provider: text("provider").notNull(), mediaType: text("media_type").notNull().references(() => mediaTypes.code),
  externalCreatorName: text("external_creator_name").notNull(), normalizedExternalCreatorName: text("normalized_external_creator_name").notNull(), ...timestamps(),
}, (t) => [uniqueIndex("provider_creator_exclusions_key_unique").on(t.provider, t.mediaType, t.normalizedExternalCreatorName).where(sql`${t.externalCreatorId} is null`), uniqueIndex("provider_creator_exclusions_identity_unique").on(t.provider, t.externalCreatorId).where(sql`${t.externalCreatorId} is not null`), check("provider_creator_exclusions_identity_check", sql`${t.externalCreatorId} is null or (((${t.provider} in ('fantlab','bgg') and ${t.externalCreatorId} ~ '^[1-9][0-9]*$') or (${t.provider} = 'igdb' and ${t.externalCreatorId} ~ '^company:[1-9][0-9]*$') or (${t.provider} = 'tmdb' and ${t.externalCreatorId} ~ '^(company|network|person):[1-9][0-9]*$') or (${t.provider} = 'anilist' and ${t.externalCreatorId} ~ '^(person|studio):[1-9][0-9]*$') or (${t.provider} = 'rawg' and ${t.externalCreatorId} ~ '^(developer|publisher):[1-9][0-9]*$') or (${t.provider} in ('comic-vine','mangaupdates') and ${t.externalCreatorId} ~ '^(person|publisher):[1-9][0-9]*$') or (${t.provider} = 'roblox' and ${t.externalCreatorId} ~ '^(user|group):[1-9][0-9]*$') or (${t.provider} = 'musicbrainz' and ${t.externalCreatorId} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')))`)]);
// One source per provider value preserves aliases mapped to the same creator.
export const entryCreatorSources = pgTable("entry_creator_sources", {
  bindingId: integer("binding_id"),
  sourcePosition: integer("source_position"),
  entryId: integer("entry_id").notNull(), creatorId: integer("creator_id").notNull(), roleId: integer("role_id").notNull(),
  provider: text("provider").notNull(), normalizedExternalCreatorName: text("normalized_external_creator_name").notNull(),
}, (t) => [primaryKey({ columns: [t.entryId, t.creatorId, t.roleId, t.provider, t.normalizedExternalCreatorName] }), foreignKey({ columns: [t.entryId, t.creatorId, t.roleId], foreignColumns: [entryCreators.entryId, entryCreators.creatorId, entryCreators.roleId] }).onDelete("cascade"), index("entry_creator_sources_binding_idx").on(t.bindingId), foreignKey({name: "entry_creator_sources_binding_owner_fk", columns: [t.bindingId,t.creatorId,t.provider], foreignColumns: [providerCreatorBindings.id,providerCreatorBindings.creatorId,providerCreatorBindings.provider]}).onDelete("restrict")]);

export const musicBrainzWorkReleases = pgTable("musicbrainz_work_releases", {
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  releaseGroupMbid: uuid("release_group_mbid").notNull(),
  excluded: boolean("excluded").notNull().default(false),
}, (t) => [
  primaryKey({ columns: [t.mediaItemId, t.releaseGroupMbid] }),
  uniqueIndex("musicbrainz_work_releases_confirmed_mbid_idx").on(t.releaseGroupMbid).where(sql`not ${t.excluded}`),
]);

export const mediaItemMetadata = pgTable("media_item_metadata", {
  mediaItemId: integer("media_item_id")
    .primaryKey()
    .references(() => mediaItems.id, { onDelete: "cascade" }),
  facts: jsonb("facts")
    .$type<Record<string, unknown>>()
    .default(sql`'{}'::jsonb`)
    .notNull(),
  sourceProvider: text("source_provider"),
  sourceExternalId: text("source_external_id"),
  sourceUrl: text("source_url"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  ...timestamps(),
}, (t) => [index("media_item_metadata_source_entry_idx").on(t.sourceProvider,t.mediaItemId),
  index("media_item_metadata_comic_vine_issues_pending_idx").on(sql`coalesce(${t.facts}->>'comicVineIssueLastAttemptAt', '')`, t.mediaItemId).where(sql`${t.sourceProvider} = 'comic-vine' and not (${t.facts} @> '{"comicVineIssuesComplete":true}'::jsonb)`),
  index("media_item_metadata_tmdb_episode_turn_idx").on(sql`coalesce(${t.facts}->>'tmdbSeasonEpisodesLastAttemptAt','')`, t.mediaItemId)
    .where(sql`${t.sourceProvider}='tmdb'`),
  index("media_item_metadata_musicbrainz_tracklist_turn_idx").on(sql`coalesce(${t.facts}->>'musicbrainzTracklistLastAttemptAt','')`, t.mediaItemId)
    .where(sql`${t.sourceProvider}='musicbrainz'`),
  index("media_item_metadata_anilist_creators_pending_idx").on(t.mediaItemId).where(sql`${t.sourceProvider} in ('anilist','jikan') and ${t.sourceExternalId} ~ '^[1-9][0-9]*$' and not (${t.facts} @> '{"anilistCreatorsComplete":true}'::jsonb or ${t.facts} @> '{"anilistCreatorsUnavailable":true}'::jsonb)`),
]);

export const mediaItemProviderSnapshots = pgTable(
  "media_item_provider_snapshots",
  {
    mediaItemId: integer("media_item_id")
      .primaryKey()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    providerCode: text("provider_code").notNull(),
    externalId: text("external_id").notNull(),
    mediaType: text("media_type").notNull().references(() => mediaTypes.code),
    title: text("title").notNull(),
    originalTitle: text("original_title"),
    description: text("description"),
    releaseYear: integer("release_year"),
    sourceUrl: text("source_url"),
    facts: jsonb("facts").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    payloadHash: text("payload_hash").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps(),
  },
  (table) => [
    index("media_item_provider_snapshots_provider_external_idx").on(
      table.providerCode,
      table.externalId,
    ),
    check("media_item_provider_snapshots_provider_check", sql`btrim(${table.providerCode}) <> ''`),
    check("media_item_provider_snapshots_external_id_check", sql`btrim(${table.externalId}) <> ''`),
    check("media_item_provider_snapshots_title_check", sql`btrim(${table.title}) <> ''`),
  ],
);

export const mediaItemEditorialSummaries = pgTable("media_item_editorial_summaries", {
  mediaItemId: integer("media_item_id").primaryKey()
    .references(() => mediaItems.id, { onDelete: "cascade" }),
  summary: text("summary"),
  status: text("status").notNull(),
  generatedAt: timestamp("generated_at", { withTimezone: true }),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  modelId: text("model_id"),
  sourceHash: text("source_hash"),
  locked: boolean("locked").default(false).notNull(),
  ...timestamps(),
}, (table) => [
  check("media_item_editorial_summaries_status_check", sql`${table.status} in ('ready', 'unusable')`),
  check("media_item_editorial_summaries_ready_check", sql`${table.status} <> 'ready' or nullif(btrim(${table.summary}), '') is not null`),
]);

export const mediaItemFranchises = pgTable(
  "media_item_franchises",
  {
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    franchiseId: integer("franchise_id")
      .notNull()
      .references(() => franchises.id, { onDelete: "cascade" }),
    createdByAuthorId: integer("created_by_author_id").references(() => authors.id, {
      onDelete: "set null",
    }),
    publicationStatus: publicationStatusEnum("publication_status")
      .default(PUBLISHED_PUBLICATION_STATUS)
      .notNull(),
    ...timestamps(),
  },
  (table) => [
    primaryKey({
      columns: [table.mediaItemId, table.franchiseId],
      name: "media_item_franchises_pk",
    }),
    index("media_item_franchises_franchise_media_item_idx").on(
      table.franchiseId,
      table.mediaItemId,
    ),
    index("media_item_franchises_publication_status_idx").on(table.publicationStatus),
    index("media_item_franchises_created_by_author_idx").on(table.createdByAuthorId),
  ],
);

export const mediaItemFranchiseRemovalRequests = pgTable(
  "media_item_franchise_removal_requests",
  {
    mediaItemId: integer("media_item_id").notNull(),
    franchiseId: integer("franchise_id").notNull(),
    requestedByAuthorId: integer("requested_by_author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    ...timestamps(),
  },
  (table) => [
    primaryKey({
      columns: [table.mediaItemId, table.franchiseId],
      name: "media_item_franchise_removal_requests_pk",
    }),
    foreignKey({
      columns: [table.mediaItemId, table.franchiseId],
      foreignColumns: [mediaItemFranchises.mediaItemId, mediaItemFranchises.franchiseId],
      name: "media_item_franchise_removal_requests_link_fk",
    }).onDelete("cascade"),
    index("media_item_franchise_removal_requests_author_id_idx").on(table.requestedByAuthorId),
  ],
);

export const titleParts = pgTable("title_parts", {
  id: serial("id").primaryKey(),
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id),
  type: text("type").$type<import("@/lib/media/title-parts").TitlePartType>().notNull(),
  number: integer("number").notNull(),
  name: text("name"),
  description: text("description"),
  year: integer("year"),
  sourceProvider: text("source_provider"),
  externalId: text("external_id"),
  airDate: date("air_date"),
  episodeCount: integer("episode_count"),
  posterSourceUrl: text("poster_source_url"),
  coverUrl: text("cover_url"),
  coverThumbUrl: text("cover_thumb_url"),
  sortOrder: integer("sort_order").notNull(),
  facts: jsonb("facts").$type<Record<string, unknown>>().default({}).notNull(),
  ...timestamps(),
}, (table) => [
  unique("title_parts_media_type_number_unique").on(table.mediaItemId, table.type, table.number),
  unique("title_parts_media_id_unique").on(table.mediaItemId, table.id),
  uniqueIndex("title_parts_provider_external_unique").on(table.mediaItemId, table.sourceProvider, table.externalId)
    .where(sql`${table.sourceProvider} is not null and ${table.externalId} is not null`),
  index("title_parts_media_sort_idx").on(table.mediaItemId, table.sortOrder, table.id),
  index("title_parts_tmdb_episode_pending_idx").on(table.mediaItemId, sql`coalesce(${table.facts}->'episodesError'->>'nextRetryAt','')`, table.number, table.id)
    .where(sql`${table.type}='season' and ${table.sourceProvider}='tmdb' and ${table.number}>0 and jsonb_typeof(${table.facts}->'episodes') is distinct from 'array'`),
  index("title_parts_tmdb_episode_refresh_idx").on(table.mediaItemId, sql`coalesce(${table.facts}->>'episodesLoadedAt','')`, table.number, table.id)
    .where(sql`${table.type}='season' and ${table.sourceProvider}='tmdb' and ${table.number}>0`),
  index("title_parts_musicbrainz_pending_idx").on(table.mediaItemId, sql`coalesce(${table.facts}->'tracklistError'->>'nextRetryAt','')`, table.id)
    .where(sql`${table.type}='album' and ${table.sourceProvider}='musicbrainz' and
      (jsonb_typeof(${table.facts}->'tracklist') is distinct from 'array'
        or (${table.facts} ? 'musicBrainzAuthorVersion' and
          (${table.facts}->'musicBrainzAuthorVersion' is distinct from '2'::jsonb
            or ${table.facts}->>'tracklistReleaseMbid' is distinct from lower(${table.facts}->>'releaseMbid'))))`),
  index("title_parts_musicbrainz_release_idx").on(sql`lower(${table.facts}->>'releaseMbid')`, table.mediaItemId, table.id)
    .where(sql`${table.type}='album' and ${table.sourceProvider}='musicbrainz'`),
  check("title_parts_type_check", sql`${table.type} in ('season', 'issue', 'volume', 'part', 'album')`),
  check("title_parts_facts_check", sql`jsonb_typeof(${table.facts}) = 'object'`),
  check("title_parts_number_check", sql`${table.number} >= 0`),
  check("title_parts_episode_count_check", sql`${table.episodeCount} >= 0`),
  check("title_parts_source_check", sql`(${table.sourceProvider} is null and ${table.externalId} is null) or
    (nullif(btrim(${table.sourceProvider}), '') is not null and nullif(btrim(${table.externalId}), '') is not null)`),
]);

export const ratings = pgTable(
  "ratings",
  {
    id: serial("id").primaryKey(),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id),
    partId: integer("part_id"),
    score: integer("score").notNull(),
    ...timestamps(),
  },
  (table) => [
    index("ratings_author_updated_id_idx").on(table.authorId, sql`${table.updatedAt} desc`, sql`${table.id} desc`),
    index("ratings_author_id_idx").on(table.authorId),
    uniqueIndex("ratings_overall_unique").on(table.mediaItemId, table.authorId).where(sql`${table.partId} is null`),
    uniqueIndex("ratings_part_unique").on(table.mediaItemId, table.authorId, table.partId).where(sql`${table.partId} is not null`),
    index("ratings_media_part_idx").on(table.mediaItemId, table.partId),
    foreignKey({ columns: [table.mediaItemId, table.partId], foreignColumns: [titleParts.mediaItemId, titleParts.id], name: "ratings_part_media_fk" }),
    check(
      "ratings_score_whole_1_to_10_check",
      sql`${table.score} >= 10 and ${table.score} <= 100 and ${table.score} % 10 = 0`,
    ),
  ],
);

export const mediaItemRatingStats = pgTable(
  "media_item_rating_stats",
  {
    mediaItemId: integer("media_item_id")
      .primaryKey()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    ratingsCount: integer("ratings_count").notNull(),
    scoreSum: numeric("score_sum", { mode: "number" }).notNull(),
  },
  (table) => [
    index("media_item_rating_stats_ratings_count_idx").on(table.ratingsCount),
    index("media_item_rating_stats_average_score_idx").on(
      sql`((${table.scoreSum})::double precision / ${table.ratingsCount})`,
    ),
    index("media_item_rating_stats_quality_media_item_idx")
      .on(table.mediaItemId)
      .where(sql`${table.scoreSum} >= ${table.ratingsCount} * 70`),
    check("media_item_rating_stats_count_check", sql`${table.ratingsCount} >= 1`),
    check(
      "media_item_rating_stats_sum_check",
      sql`${table.scoreSum} between ${table.ratingsCount} * 10 and ${table.ratingsCount} * 100`,
    ),
  ],
);

export const authorMediaStatuses = pgTable(
  "author_media_statuses",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    status: text("status").$type<AuthorMediaStatus>().notNull(),
    ...timestamps(),
  },
  (table) => [
    index("author_media_statuses_author_updated_id_idx").on(table.authorId, sql`${table.updatedAt} desc`, sql`${table.id} desc`),
    unique("author_media_statuses_author_media_unique").on(table.authorId, table.mediaItemId),
    index("author_media_statuses_author_status_idx").on(table.authorId, table.status),
    index("author_media_statuses_media_item_id_idx").on(table.mediaItemId),
    check(
      "author_media_statuses_status_check",
      sql`${table.status} in (${sql.join(AUTHOR_MEDIA_STATUSES.map(schemaStringLiteral), sql`, `)})`,
    ),
  ],
);

export const authorMediaExperiences = pgTable(
  "author_media_experiences",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id),
    firstExperiencedAt: date("first_experienced_at").notNull(),
    firstExperiencedPrecision: firstExperiencedPrecisionEnum(
      "first_experienced_precision",
    ).notNull(),
    ...timestamps(),
  },
  (table) => [
    index("author_media_experiences_author_id_idx").on(table.authorId),
    unique("author_media_experiences_media_item_id_author_id_unique").on(
      table.mediaItemId,
      table.authorId,
    ),
  ],
);

export const contributions = pgTable(
  "contributions",
  {
    id: serial("id").primaryKey(),
    type: contributionTypeEnum("type").notNull(),
    authorId: integer("author_id")
      .notNull()
      .references(() => authors.id),
    primaryMediaItemId: integer("primary_media_item_id")
      .notNull()
      .references(() => mediaItems.id),
    partId: integer("part_id"),
    status: contributionStatusEnum("status").default("draft").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedByAdminId: integer("reviewed_by_admin_id").references(() => adminUsers.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    adminNote: text("admin_note"),
    ...timestamps(),
  },
  (table) => [
    index("contributions_feed_author_created_idx").on(table.authorId, sql`${table.createdAt} desc`, sql`${table.id} desc`).where(sql`${table.type}='review' and ${table.status}='published'`),
    index("contributions_feed_review_created_idx").on(sql`${table.createdAt} desc`, sql`${table.id} desc`).where(sql`${table.type}='review' and ${table.status}='published'`),
    index("contributions_status_submitted_at_idx").on(table.status, table.submittedAt),
    index("contributions_author_id_updated_at_idx").on(table.authorId, table.updatedAt),
    index("contributions_primary_media_item_id_idx").on(table.primaryMediaItemId),
    uniqueIndex("contributions_review_overall_unique").on(table.authorId, table.primaryMediaItemId)
      .where(sql`${table.type} = 'review' and ${table.partId} is null`),
    uniqueIndex("contributions_review_part_unique").on(table.authorId, table.primaryMediaItemId, table.partId)
      .where(sql`${table.type} = 'review' and ${table.partId} is not null`),
    index("contributions_media_part_idx").on(table.primaryMediaItemId, table.partId),
    foreignKey({ columns: [table.primaryMediaItemId, table.partId], foreignColumns: [titleParts.mediaItemId, titleParts.id], name: "contributions_part_media_fk" }),
    check("contributions_review_part_check", sql`${table.partId} is null or ${table.type} = 'review'`),
  ],
);

export const contributionReviews = pgTable("contribution_reviews", {
  contributionId: integer("contribution_id")
    .primaryKey()
    .references(() => contributions.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  bodyFormat: text("body_format").$type<"plain" | "markdown">().default("plain").notNull(),
  bodyTextLength: integer("body_text_length"),
}, (table) => [
  check("contribution_reviews_body_format_check", sql`${table.bodyFormat} in ('plain', 'markdown')`),
  check("contribution_reviews_body_text_length_check", sql`${table.bodyTextLength} is null or ${table.bodyTextLength} >= 0`),
]);

export const reviewReactions = pgTable(
  "review_reactions",
  {
    reviewId: integer("review_id")
      .notNull()
      .references(() => contributionReviews.contributionId, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.reviewId, table.type, table.userId],
      name: "review_reactions_pk",
    }),
    index("review_reactions_user_id_idx").on(table.userId),
    check(
      "review_reactions_type_check",
      sql`${table.type} in (${sql.raw(REVIEW_REACTION_TYPES.map((type) => `'${type}'`).join(", "))})`,
    ),
  ],
);

export const contributionMediaItems = pgTable(
  "contribution_media_items",
  {
    contributionId: integer("contribution_id")
      .notNull()
      .references(() => contributions.id, { onDelete: "cascade" }),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id),
  },
  (table) => [
    primaryKey({
      columns: [table.contributionId, table.mediaItemId],
      name: "contribution_media_items_pk",
    }),
    index("contribution_media_items_media_item_id_idx").on(table.mediaItemId),
  ],
);

export type Franchise = typeof franchises.$inferSelect;
export type NewFranchise = typeof franchises.$inferInsert;
export type AuthorAccessProfile = typeof authorAccessProfiles.$inferSelect;
export type NewAuthorAccessProfile = typeof authorAccessProfiles.$inferInsert;
export type AuthorRegistrationSettings = typeof authorRegistrationSettings.$inferSelect;
export type CoverSettings = typeof coverSettings.$inferSelect;
export type NewCoverSettings = typeof coverSettings.$inferInsert;
export type ArchiveSettings = typeof archiveSettings.$inferSelect;
export type AchievementSettings = typeof achievementSettings.$inferSelect;
export type ToastSettings = typeof toastSettings.$inferSelect;
export type ProviderSettings = typeof providerSettings.$inferSelect;
export type NewProviderSettings = typeof providerSettings.$inferInsert;
export type ProviderCredentials = typeof providerCredentials.$inferSelect;
export type NewProviderCredentials = typeof providerCredentials.$inferInsert;
export type AiProviderSettings = typeof aiProviderSettings.$inferSelect;
export type AiProviderCredentials = typeof aiProviderCredentials.$inferSelect;
export type AiScenarioProfile = typeof aiScenarioProfiles.$inferSelect;
export type AiCallLog = typeof aiCallLogs.$inferSelect;
export type AdminUser = typeof adminUsers.$inferSelect;
export type NewAdminUser = typeof adminUsers.$inferInsert;
export type AdminActivityLog = typeof adminActivityLogs.$inferSelect;
export type NewAdminActivityLog = typeof adminActivityLogs.$inferInsert;
export type AuthorAccessToken = typeof authorAccessTokens.$inferSelect;
export type NewAuthorAccessToken = typeof authorAccessTokens.$inferInsert;
export type Author = typeof authors.$inferSelect;
export type NewAuthor = typeof authors.$inferInsert;
export type MediaItem = typeof mediaItems.$inferSelect;
export type NewMediaItem = typeof mediaItems.$inferInsert;
export type MediaItemTitleAlias = typeof mediaItemTitleAliases.$inferSelect;
export type MediaItemMetadata = typeof mediaItemMetadata.$inferSelect;
export type NewMediaItemMetadata = typeof mediaItemMetadata.$inferInsert;
export type MediaItemFranchise = typeof mediaItemFranchises.$inferSelect;
export type NewMediaItemFranchise = typeof mediaItemFranchises.$inferInsert;
export type TitlePart = typeof titleParts.$inferSelect;
export type NewTitlePart = typeof titleParts.$inferInsert;
export type Rating = typeof ratings.$inferSelect;
export type NewRating = typeof ratings.$inferInsert;
export type AuthorMediaExperience = typeof authorMediaExperiences.$inferSelect;
export type NewAuthorMediaExperience = typeof authorMediaExperiences.$inferInsert;
export type Contribution = typeof contributions.$inferSelect;
export type NewContribution = typeof contributions.$inferInsert;
export type ContributionReview = typeof contributionReviews.$inferSelect;
export type NewContributionReview = typeof contributionReviews.$inferInsert;
export type ReviewReaction = typeof reviewReactions.$inferSelect;
export type NewReviewReaction = typeof reviewReactions.$inferInsert;
export type ContributionMediaItem = typeof contributionMediaItems.$inferSelect;
export type NewContributionMediaItem = typeof contributionMediaItems.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type NotificationTransportSettings = typeof notificationTransportSettings.$inferSelect;
export type NewNotificationTransportSettings = typeof notificationTransportSettings.$inferInsert;
export type NotificationTransportRoute = typeof notificationTransportRoutes.$inferSelect;
export type NewNotificationTransportRoute = typeof notificationTransportRoutes.$inferInsert;
export type QuizQuestionTemplate = typeof quizQuestionTemplates.$inferSelect;
export type NewQuizQuestionTemplate = typeof quizQuestionTemplates.$inferInsert;

// Persistent provider evidence exists independently of moderation and expiring job history.
export const gameCompanyProfiles = pgTable("game_company_profiles", {
  provider: text("provider").notNull(), externalId: text("external_id").notNull(),
  name: text("name").notNull(), sourceUrl: text("source_url"),
  details: jsonb("details").$type<Record<string, unknown>>().default({}).notNull(),
  imageUrl: text("image_url"), imageObjectKey: text("image_object_key"), imageContentHash: text("image_content_hash"),
  profileStatus: text("profile_status").notNull().default("pending"),
  imageStatus: text("image_status").notNull().default("pending"),
  error: text("error"), fetchedAt: timestamp("fetched_at", { withTimezone: true }), ...timestamps(),
}, t => [primaryKey({ columns: [t.provider, t.externalId] }),
  check("game_company_profiles_identity_check", sql`(${t.provider} = 'igdb' and ${t.externalId} ~ '^company:[1-9][0-9]*$') or (${t.provider} = 'tmdb' and ${t.externalId} ~ '^(company|network):[1-9][0-9]*$') or (${t.provider}='rawg' and ${t.externalId} ~ '^(developer|publisher):[1-9][0-9]*$')`),
  check("game_company_profiles_status_check", sql`${t.profileStatus} in ('pending','ready','missing') and ${t.imageStatus} in ('pending','ready','missing')`),
]);
export const gameCompanyRosters = pgTable("game_company_rosters", {
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(), sourceExternalId: text("source_external_id").notNull(),
  references: jsonb("references").$type<GameCompanyReference[]>().notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(), ...timestamps(),
}, t => [primaryKey({ columns: [t.mediaItemId, t.provider] }),
  check("game_company_rosters_provider_check", sql`${t.provider} in ('igdb','rawg')`),
  index("game_company_rosters_references_idx").using("gin", t.references),
  index("game_company_rosters_provider_entry_idx").on(t.provider, t.mediaItemId),
]);
// Full external responses; working tables never depend on reading payload here.
export const providerSnapshots = pgTable("provider_snapshots", {
  id: serial("id").primaryKey(),
  providerCode: text("provider_code").notNull(),
  resourceType: text("resource_type").notNull(),
  externalId: text("external_id").notNull(),
  apiMethod: text("api_method").notNull(),
  requestParams: jsonb("request_params").$type<Record<string, import("@/lib/providers/types").JSONValue>>().notNull().default({}),
  requestKey: text("request_key").notNull(),
  payload: jsonb("payload").$type<import("@/lib/providers/types").JSONValue>().notNull(),
  contentType: text("content_type").notNull(),
  payloadHash: text("payload_hash").notNull(),
  requestStartedAt: timestamp("request_started_at", {withTimezone: true, precision: 3}).notNull(),
  fetchedAt: timestamp("fetched_at", {withTimezone: true, precision: 3}).notNull(),
}, (t) => [
  uniqueIndex("provider_snapshots_identity_unique").on(t.providerCode,t.resourceType,t.externalId,t.apiMethod,t.requestKey),
  index("provider_snapshots_anilist_mal_idx").on(sql`(${t.payload}->>'idMal')`).where(sql`${t.providerCode}='anilist' and ${t.resourceType}='anime' and ${t.apiMethod}='anime.creators'`),
  check("provider_snapshots_identity_check",sql`btrim(${t.providerCode}) <> '' and btrim(${t.resourceType}) <> '' and btrim(${t.externalId}) <> '' and btrim(${t.apiMethod}) <> ''`),
  check("provider_snapshots_params_check",sql`jsonb_typeof(${t.requestParams}) = 'object'`),
]);
export const providerPartSnapshotLinks = pgTable("provider_part_snapshot_links", {
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  snapshotId: integer("snapshot_id").notNull().references(() => providerSnapshots.id, { onDelete: "cascade" }),
  partId: integer("part_id").references(() => titleParts.id, { onDelete: "set null" }),
}, (t) => [
  primaryKey({ columns: [t.mediaItemId, t.snapshotId] }),
  foreignKey({ name: "provider_part_snapshot_links_part_media_fk", columns: [t.mediaItemId, t.partId], foreignColumns: [titleParts.mediaItemId, titleParts.id] }),
  index("provider_part_snapshot_links_snapshot_idx").on(t.snapshotId),
  index("provider_part_snapshot_links_part_idx").on(t.mediaItemId, t.partId),
  index("provider_part_snapshot_links_part_id_idx").on(t.partId),
]);
export const providerSnapshotLinks = pgTable("provider_snapshot_links", {
  snapshotId: integer("snapshot_id").notNull().references(() => providerSnapshots.id,{onDelete:"cascade"}),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  purpose: text("purpose").$type<"primary" | "dependency">().notNull(),
}, (t) => [
  primaryKey({columns:[t.snapshotId,t.entityType,t.entityId,t.purpose]}),
  index("provider_snapshot_links_entity_idx").on(t.entityType,t.entityId,t.purpose,t.snapshotId),
  check("provider_snapshot_links_values_check",sql`btrim(${t.entityType}) <> '' and btrim(${t.entityId}) <> '' and ${t.purpose} in ('primary','dependency')`),
]);

/** Revoked confirmations remain historical; accepting again creates a new row. */
export const personalDataConsents = pgTable("personal_data_consents", {
  id: serial("id").primaryKey(),
  authorId: integer("author_id").notNull().references(() => authors.id, { onDelete: "cascade" }),
  version: text("version").notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).defaultNow().notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("personal_data_consents_active_unique").on(table.authorId, table.version).where(sql`${table.revokedAt} is null`),
  index("personal_data_consents_author_idx").on(table.authorId),
  check("personal_data_consents_version_check", sql`btrim(${table.version}) <> ''`),
  check("personal_data_consents_revoked_check", sql`${table.revokedAt} is null or ${table.revokedAt} >= ${table.acceptedAt}`),
]);

export const personalDataConsentSettings = pgTable("personal_data_consent_settings", {
  requireConsent: boolean("require_consent").notNull().default(false),
  id: integer("id").primaryKey().default(1),
  operatorDetails: text("operator_details").notNull().default(""),
  contact: text("contact").notNull().default(""),
}, (table) => [check("personal_data_consent_settings_singleton_check", sql`${table.id} = 1`)]);

export const analyticsSettings = pgTable("analytics_settings", {
  id: integer("id").primaryKey().default(1),
  enabled: boolean("enabled").notNull().default(false),
}, (table) => [check("analytics_settings_singleton_check", sql`${table.id} = 1`)]);

// OAuth proof grants are session-bound; no provider tokens are persisted.
export const accountMergeGrants = pgTable("account_merge_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  initiatorAuthorId: integer("initiator_author_id").notNull().references(() => authors.id),
  initiatorSessionId: integer("initiator_session_id").notNull(),
  secondaryAuthorId: integer("secondary_author_id").notNull().references(() => authors.id),
  identityId: integer("identity_id").notNull(),
  provider: text("provider").notNull(),
  configurationRevision: uuid("configuration_revision").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  resultAuthorId: integer("result_author_id").references(() => authors.id),
  resultSessionId: integer("result_session_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  index("account_merge_grants_expiry_idx").on(t.expiresAt),
  index("account_merge_grants_initiator_idx").on(t.initiatorAuthorId),
  index("account_merge_grants_secondary_idx").on(t.secondaryAuthorId),
  index("account_merge_grants_result_idx").on(t.resultAuthorId),
  check("account_merge_grants_distinct", sql`${t.initiatorAuthorId} <> ${t.secondaryAuthorId}`),
  check("account_merge_grants_result", sql`(${t.consumedAt} is null and ${t.resultAuthorId} is null and ${t.resultSessionId} is null) or (${t.consumedAt} is not null and ${t.resultAuthorId} is not null and ${t.resultSessionId} is not null)`),
]);

// Private operational archive: never expose through public/profile queries.
export const accountMergeArchive = pgTable("account_merge_archive", {
  id: serial("id").primaryKey(),
  mergeId: uuid("merge_id").notNull().references(() => accountMergeGrants.id),
  sourceAuthorId: integer("source_author_id").notNull().references(() => authors.id),
  tableName: text("table_name").notNull(),
  entityKey: text("entity_key").notNull(),
  reason: text("reason").notNull(),
  snapshot: jsonb("snapshot").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  index("account_merge_archive_merge_idx").on(t.mergeId),
  index("account_merge_archive_entity_idx").on(t.tableName, t.entityKey),
]);

// Tier lists keep only archive IDs; availability is checked at every public read.
export const tierListTemplates = pgTable('tier_list_templates', {
  id: serial('id').primaryKey(), name: text('name').notNull(),
  configuration: jsonb('configuration').$type<import('@/lib/tier-lists/model').TierConfiguration>().notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  createdByAdminId: integer('created_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  updatedByAdminId: integer('updated_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  ...timestamps(),
}, table => [uniqueIndex('tier_list_templates_default_idx').on(table.isDefault).where(sql`${table.isDefault}`)]);
export const tierLists = pgTable('tier_lists', {
  id: serial('id').primaryKey(), publicId: uuid('public_id').notNull().defaultRandom().unique(),
  authorId: integer('author_id').notNull().references(() => authors.id), title: text('title').notNull(), description: text('description'),
  templateId: integer('template_id').references(() => tierListTemplates.id, { onDelete: 'set null' }),
  configuration: jsonb('configuration').$type<import('@/lib/tier-lists/model').TierConfiguration>().notNull(),
  distribution: jsonb('distribution').$type<import('@/lib/tier-lists/model').TierDistribution>().notNull(),
  status: text('status').$type<'draft' | 'published'>().notNull().default('draft'),
  hiddenAt: timestamp('hidden_at', { withTimezone: true }), hiddenReason: text('hidden_reason'),
  previewObjectKey: text('preview_object_key'), previewVersion: integer('preview_version'),
  previewMediaIds: jsonb('preview_media_ids').$type<number[]>().notNull().default([]),
  version: integer('version').notNull().default(1), clientCreationId: uuid('client_creation_id').notNull(),
  firstPublishedAt: timestamp('first_published_at', { withTimezone: true }), ...timestamps(),
}, table => [
  uniqueIndex('tier_lists_author_creation_idx').on(table.authorId, table.clientCreationId),
  index('tier_lists_author_status_idx').on(table.authorId, table.status),
  index('tier_lists_public_feed_idx').on(table.firstPublishedAt, table.id).where(sql`${table.status}='published' and ${table.hiddenAt} is null`),
  index('tier_lists_author_feed_idx').on(table.authorId, table.firstPublishedAt, table.id).where(sql`${table.status}='published' and ${table.hiddenAt} is null`),
  index('tier_lists_title_search_idx').using('gin', normalizedSearchIndexSql(table.title)),
  check('tier_lists_status_check', sql`${table.status} in ('draft','published')`),
  check('tier_lists_title_check', sql`char_length(btrim(${table.title})) between 1 and 80`),
  check('tier_lists_version_check', sql`${table.version} > 0`),
  check('tier_lists_preview_check', sql`(${table.previewObjectKey} is null and ${table.previewVersion} is null) or (${table.previewObjectKey} is not null and ${table.previewVersion} is not null and ${table.previewVersion} > 0 and ${table.previewVersion} <= ${table.version})`),
]);
export const tierListSettings = pgTable('tier_list_settings', {
  id: integer('id').primaryKey().default(1),
  maxEntries: integer('max_entries').notNull().default(200), maxDrafts: integer('max_drafts').notNull().default(10),
  maxPublished: integer('max_published').notNull().default(30), publicationsPerDay: integer('publications_per_day').notNull().default(5),
  creationsPerDay: integer('creations_per_day').notNull().default(20), maxLevels: integer('max_levels').notNull().default(10),
  updatedByAdminId: integer('updated_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }), ...timestamps(),
}, table => [check('tier_list_settings_bounds', sql`${table.id}=1 and ${table.maxEntries} between 1 and 1000 and ${table.maxLevels} between 1 and 20 and ${table.maxDrafts} between 1 and 1000 and ${table.maxPublished} between 1 and 1000 and ${table.publicationsPerDay} between 1 and 1000 and ${table.creationsPerDay} between 1 and 1000`)]);
export const tierListQuotaEvents = pgTable('tier_list_quota_events', {
  id: serial('id').primaryKey(), authorId: integer('author_id').notNull().references(() => authors.id),
  kind: text('kind').$type<'created'|'published'>().notNull(), occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [index('tier_list_quota_events_author_time_idx').on(table.authorId, table.kind, table.occurredAt), check('tier_list_quota_events_kind_check', sql`${table.kind} in ('created','published')`)]);

export { classificationMigrationRuns } from "./classification-migration-schema";

export { wikidataSchema, wikidataExternalIds } from "./wikidata-schema";

export const collectionImportSettings = pgTable("collection_import_settings", {
  minIntervalMinutes: integer("min_interval_minutes").notNull().default(30),
  maxStartsPerDay: integer("max_starts_per_day").notNull().default(5),
  maxConcurrentImports: integer("max_concurrent_imports").notNull().default(2),
  maxQueuedImports: integer("max_queued_imports").notNull().default(20),
  kinopoiskRequestTimeoutSeconds: integer("kinopoisk_request_timeout_seconds").notNull().default(10),
  id: integer("id").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
}, (table) => [check("collection_import_settings_singleton_check", sql`${table.id} = 1`),
  check("collection_import_settings_timeout_check", sql`${table.kinopoiskRequestTimeoutSeconds} between 5 and 120`),
  check("collection_import_settings_interval_check", sql`${table.minIntervalMinutes} between 1 and 10080`),
  check("collection_import_settings_daily_check", sql`${table.maxStartsPerDay} between 1 and 1000`),
  check("collection_import_settings_concurrent_check", sql`${table.maxConcurrentImports} between 1 and 20`),
  check("collection_import_settings_queued_check", sql`${table.maxQueuedImports} between 1 and 1000`)]);

export const collectionImportAttempts = pgTable("collection_import_attempts", {
  id: uuid("id").primaryKey(),
  authorId: integer("author_id").notNull().references(() => authors.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  pendingUntil: timestamp("pending_until", { withTimezone: true }),
}, (table) => [
  index("collection_import_attempts_author_created_idx").on(table.authorId, table.createdAt.desc()),
  index("collection_import_attempts_created_idx").on(table.createdAt),
  index("collection_import_attempts_pending_idx").on(table.pendingUntil).where(sql`${table.pendingUntil} is not null`),
]);

export const collectionImports = pgTable("collection_imports", {
  id: uuid("id").primaryKey(),
  authorId: integer("author_id").notNull().references(() => authors.id, { onDelete: "cascade" }),
  runId: integer("run_id").notNull().unique().references(() => jobRuns.id, { onDelete: "cascade" }),
  profileId: text("profile_id").notNull(),
  nextPage: integer("next_page").notNull().default(1),
  total: integer("total"),
  downloaded: integer("downloaded").notNull().default(0),
  processed: integer("processed").notNull().default(0),
  errors: integer("errors").notNull().default(0),
  httpRequests: integer("http_requests").notNull().default(0),
  tmdbRequests: integer("tmdb_requests").notNull().default(0),
  applyTotal: integer("apply_total").notNull().default(0),
  applied: integer("applied").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  applyErrors: integer("apply_errors").notNull().default(0),
  applyProcessed: integer("apply_processed").notNull().default(0),
  transferRatings: boolean("transfer_ratings").notNull().default(true),
  overwriteRatings: boolean("overwrite_ratings").notNull().default(false),
  stage: text("stage").$type<"download" | "match" | "ready" | "applying" | "applied">().notNull().default("download"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [index("collection_imports_author_created_idx").on(table.authorId, table.createdAt.desc(), table.id.desc())]);

export const collectionImportEntries = pgTable("collection_import_entries", {
  importId: uuid("import_id").notNull().references(() => collectionImports.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  externalId: text("external_id").notNull(),
  entry: jsonb("entry").$type<ImportedCollectionEntry>().notNull(),
  category: text("category").$type<ResultCategory>(),
  preview: jsonb("preview").$type<Preview>(),
  selectedCandidate: jsonb("selected_candidate").$type<import("@/lib/collection-import/background-model").PublicCandidate>(),
  tmdbCheckpoint: jsonb("tmdb_checkpoint").$type<import("@/lib/collection-import/kinopoisk/resolve").TmdbLookupCheckpoint>(),
  applyStatus: text("apply_status").$type<"applied" | "skipped" | "error">(),
  applyError: text("apply_error"),
}, (table) => [
  primaryKey({ columns: [table.importId, table.position] }),
  uniqueIndex("collection_import_entries_external_idx").on(table.importId, table.externalId),
  index("collection_import_entries_category_idx").on(table.importId, table.category, table.position),
]);

export const seasonalSkinSettings = pgTable("seasonal_skin_settings", {
  id: integer("id").primaryKey().default(1),
  enabled: boolean("enabled").default(false).notNull(),
  skinId: text("skin_id"),
  snowflakeEffects: jsonb("snowflake_effects").$type<import("@/lib/seasonal-skins/snowflake").SnowflakeSettings>(),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  updatedByAdminId: integer("updated_by_admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  ...timestamps(),
}, (table) => [
  check("seasonal_skin_settings_singleton", sql`${table.id} = 1`),
  check("seasonal_skin_settings_period", sql`${table.endsAt} > ${table.startsAt}`),
  check("seasonal_skin_settings_selection", sql`not ${table.enabled} or ${table.skinId} is not null`),
]);

export const quizAnswerGroups = pgTable("quiz_answer_groups", {
  id: serial("id").primaryKey(),
  quizId: integer("quiz_id").notNull().references(() => quizzes.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  seriesId: integer("series_id").references(() => franchises.id, { onDelete: "restrict" }),
  includeDescendants: boolean("include_descendants").notNull().default(true),
}, t => [
  unique().on(t.quizId, t.position),
  unique().on(t.quizId, t.id),
  index("quiz_answer_groups_series_idx").on(t.seriesId),
]);

export const quizAnswerOptions = pgTable("quiz_answer_options", {
  quizId: integer("quiz_id").notNull(),
  groupId: integer("group_id").notNull(),
  mediaItemId: integer("media_item_id").notNull().references(() => mediaItems.id, { onDelete: "restrict" }),
  position: integer("position").notNull(),
}, t => [
  primaryKey({ columns: [t.quizId, t.mediaItemId] }),
  unique().on(t.quizId, t.groupId, t.position),
  index("quiz_answer_options_entry_idx").on(t.mediaItemId),
  foreignKey({ name: "quiz_options_group_fk", columns: [t.quizId, t.groupId], foreignColumns: [quizAnswerGroups.quizId, quizAnswerGroups.id] }).onDelete("cascade"),
]);

export const quizParticipantAnswers = pgTable("quiz_participant_answers", {
  quizId: integer("quiz_id").notNull(),
  authorId: integer("author_id").notNull(),
  groupId: integer("group_id").notNull(),
  mediaItemId: integer("media_item_id").notNull(),
  guessedAt: timestamp("guessed_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  primaryKey({ columns: [t.quizId, t.authorId, t.groupId] }),
  index("quiz_participant_answers_order_idx").on(t.quizId, t.authorId, t.guessedAt, t.groupId),
  foreignKey({ name: "quiz_answers_participant_fk", columns: [t.quizId, t.authorId], foreignColumns: [quizParticipants.quizId, quizParticipants.authorId] }).onDelete("cascade").onUpdate("cascade"),
  foreignKey({ name: "quiz_answers_option_fk", columns: [t.quizId, t.mediaItemId], foreignColumns: [quizAnswerOptions.quizId, quizAnswerOptions.mediaItemId] }).onDelete("cascade"),
]);
