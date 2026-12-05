import { resolveMusicBrainzHttpIntervalSeconds } from "@/lib/providers/musicbrainz-http-settings";
import { and, asc, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import type { DbTransaction } from "@/db/transaction";
import {
  providerCredentials,
  providerRateLimits,
  providerImageSettings,
  providerSettings,
  coverSettings,
} from "@/db/schema";
import {
  DEFAULT_COVER_CANDIDATE_LIMIT,
  DEFAULT_COVER_MAX_BYTES,
  DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_DAY,
  DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_SECOND,
  DEFAULT_PROVIDER_RESPONSE_MAX_MIB,
  DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS,
  DEFAULT_TMDB_COVER_RESULT_SCAN_LIMIT,
  resolveProviderRequestTimeoutMs,
} from "@/lib/covers/config";
import {
  decryptCoverProviderCredentials,
  encryptCoverProviderCredentials,
} from "@/lib/covers/credential-crypto";
import {
  getCoverProviderCredentialHint,
  parseCoverProviderCredentials,
} from "@/lib/covers/credential-definitions";
import {
  getCoverProviderDefaultSettings,
  getCoverProviderSettingKey,
  type CoverProviderMediaSetting,
  type TitleSearchMode,
} from "@/lib/covers/provider-settings";
import type { CoverProviderCode } from "@/lib/covers/types";
import type { MediaType } from "@/lib/media/types";

export type CoverSettingsValue = {
  candidateLimit: number;
  tmdbResultScanLimit: number;
  coverMaxBytes: number;
  providerResponseMaxMib: number;
  providerRequestTimeoutMs: number;
};

export type CoverProviderSettingsValue = {
  mediaType: MediaType;
  providerCode: CoverProviderCode;
  enabled: boolean;
  titleSearchMode: TitleSearchMode;
  coverSearchEnabled: boolean;
  priority: number;
};

export type CoverProviderCredentialStatus = {
  providerCode: CoverProviderCode;
  hasCredentials: boolean;
  keyHint: string | null;
  updatedAt: Date | null;
};

export type CoverProviderRateLimitValue = {
  providerCode: CoverProviderCode;
  searchesPerDay: number;
  backgroundRequestsPerDay: number;
  backgroundRequestsPerSecond: number;
  httpIntervalSeconds?: number;
};

export type CoverProviderImageSetting = {
  providerCode: CoverProviderCode;
  proxyImagesEnabled: boolean;
};

export const DEFAULT_COVER_SETTINGS = {
  candidateLimit: DEFAULT_COVER_CANDIDATE_LIMIT,
  tmdbResultScanLimit: DEFAULT_TMDB_COVER_RESULT_SCAN_LIMIT,
  coverMaxBytes: DEFAULT_COVER_MAX_BYTES,
  providerResponseMaxMib: DEFAULT_PROVIDER_RESPONSE_MAX_MIB,
  providerRequestTimeoutMs: DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS,
} satisfies CoverSettingsValue;

const COVER_SETTINGS_ID = 1;
const DEFAULT_PROVIDER_SEARCHES_PER_DAY = 1000;

function getKnownProviderCodes() {
  return getCoverProviderDefaultSettings().map((provider) => provider.providerCode);
}

function isKnownProviderCode(value: string): value is CoverProviderCode {
  return getKnownProviderCodes().some((providerCode) => providerCode === value);
}

function isKnownProviderSetting(
  value: {
    mediaType: string;
    providerCode: string;
    enabled: boolean;
    titleSearchMode: string;
    coverSearchEnabled: boolean;
    priority: number;
  },
  defaultSettings: readonly CoverProviderMediaSetting[],
): value is CoverProviderSettingsValue {
  return defaultSettings.some(
    (setting) =>
      setting.mediaType === value.mediaType &&
      setting.providerCode === value.providerCode &&
      (value.titleSearchMode === "parallel" ||
        value.titleSearchMode === "fallback" ||
        value.titleSearchMode === "off") &&
      isKnownProviderCode(value.providerCode),
  );
}

async function ensureCoverProviderSettingsExistDisabled(providerCode: CoverProviderCode) {
  const values = getCoverProviderDefaultSettings()
    .filter((setting) => setting.providerCode === providerCode)
    .map((setting) => ({
      mediaType: setting.mediaType,
      providerCode: setting.providerCode,
      enabled: false,
      titleSearchMode: setting.titleSearchMode,
      coverSearchEnabled: setting.coverSearchEnabled,
      priority: setting.priority,
      updatedAt: new Date(),
    }));

  if (values.length === 0) {
    return;
  }

  await db
    .insert(providerSettings)
    .values(values)
    .onConflictDoNothing({
      target: [providerSettings.mediaType, providerSettings.providerCode],
    });
}

function normalizeCoverSettings(row: CoverSettingsValue | null): CoverSettingsValue {
  return {
    candidateLimit: row?.candidateLimit ?? DEFAULT_COVER_SETTINGS.candidateLimit,
    tmdbResultScanLimit:
      row?.tmdbResultScanLimit ?? DEFAULT_COVER_SETTINGS.tmdbResultScanLimit,
    coverMaxBytes: row?.coverMaxBytes ?? DEFAULT_COVER_SETTINGS.coverMaxBytes,
    providerResponseMaxMib: row?.providerResponseMaxMib ?? DEFAULT_COVER_SETTINGS.providerResponseMaxMib,
    providerRequestTimeoutMs: resolveProviderRequestTimeoutMs(
      row?.providerRequestTimeoutMs ?? DEFAULT_COVER_SETTINGS.providerRequestTimeoutMs,
    ),
  };
}

function isMissingMediaTypeColumnError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "42703"
  );
}

export async function getCoverSettings(): Promise<CoverSettingsValue> {
  const [settings] = await db
    .select({
      candidateLimit: coverSettings.candidateLimit,
      tmdbResultScanLimit: coverSettings.tmdbResultScanLimit,
      coverMaxBytes: coverSettings.coverMaxBytes,
      providerResponseMaxMib: coverSettings.providerResponseMaxMib,
      providerRequestTimeoutMs: coverSettings.providerRequestTimeoutMs,
    })
    .from(coverSettings)
    .where(eq(coverSettings.id, COVER_SETTINGS_ID))
    .limit(1);

  return normalizeCoverSettings(settings ?? null);
}

export async function updateCoverSettings(
  input: CoverSettingsValue,
  transaction?: DbTransaction,
): Promise<CoverSettingsValue> {
  const providerRequestTimeoutMs = resolveProviderRequestTimeoutMs(
    input.providerRequestTimeoutMs,
  );
  const [settings] = await (transaction ?? db)
    .insert(coverSettings)
    .values({
      id: COVER_SETTINGS_ID,
      candidateLimit: input.candidateLimit,
      tmdbResultScanLimit: input.tmdbResultScanLimit,
      coverMaxBytes: input.coverMaxBytes,
      providerResponseMaxMib: input.providerResponseMaxMib,
      providerRequestTimeoutMs,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: coverSettings.id,
      set: {
        candidateLimit: input.candidateLimit,
        tmdbResultScanLimit: input.tmdbResultScanLimit,
        coverMaxBytes: input.coverMaxBytes,
        providerResponseMaxMib: input.providerResponseMaxMib,
        providerRequestTimeoutMs,
        updatedAt: new Date(),
      },
    })
    .returning({
      candidateLimit: coverSettings.candidateLimit,
      tmdbResultScanLimit: coverSettings.tmdbResultScanLimit,
      coverMaxBytes: coverSettings.coverMaxBytes,
      providerResponseMaxMib: coverSettings.providerResponseMaxMib,
      providerRequestTimeoutMs: coverSettings.providerRequestTimeoutMs,
    });

  return normalizeCoverSettings(settings ?? null);
}

export async function getCoverProviderSettings(): Promise<CoverProviderSettingsValue[]> {
  const defaultSettings = getCoverProviderDefaultSettings();
  let rows;

  try {
    rows = await db
      .select({
        mediaType: providerSettings.mediaType,
        providerCode: providerSettings.providerCode,
        enabled: providerSettings.enabled,
        titleSearchMode: providerSettings.titleSearchMode,
        coverSearchEnabled: providerSettings.coverSearchEnabled,
        priority: providerSettings.priority,
      })
      .from(providerSettings)
      .orderBy(
        asc(providerSettings.mediaType),
        asc(providerSettings.priority),
        asc(providerSettings.providerCode),
      );
  } catch (error) {
    if (isMissingMediaTypeColumnError(error)) {
      return defaultSettings;
    }

    throw error;
  }

  const rowsByKey = new Map(
    rows
      .filter((row) => isKnownProviderSetting(row, defaultSettings))
      .map((row) => [getCoverProviderSettingKey(row), row]),
  );

  return defaultSettings.map((defaults) => ({
    mediaType: defaults.mediaType,
    providerCode: defaults.providerCode,
    enabled: rowsByKey.get(getCoverProviderSettingKey(defaults))?.enabled ?? defaults.enabled,
    titleSearchMode:
      rowsByKey.get(getCoverProviderSettingKey(defaults))?.titleSearchMode ??
      defaults.titleSearchMode,
    coverSearchEnabled:
      rowsByKey.get(getCoverProviderSettingKey(defaults))?.coverSearchEnabled ??
      defaults.coverSearchEnabled,
    priority: rowsByKey.get(getCoverProviderSettingKey(defaults))?.priority ?? defaults.priority,
  })).sort(
    (left, right) =>
      left.mediaType.localeCompare(right.mediaType) || left.priority - right.priority,
  );
}

export async function updateCoverProviderSettings(
  input: readonly CoverProviderSettingsValue[],
): Promise<CoverProviderSettingsValue[]> {
  const knownSettingKeys = new Set(
    getCoverProviderDefaultSettings().map((setting) => getCoverProviderSettingKey(setting)),
  );
  const values = input
    .filter((provider) => knownSettingKeys.has(getCoverProviderSettingKey(provider)))
    .map((provider) => ({
      mediaType: provider.mediaType,
      providerCode: provider.providerCode,
      enabled: provider.enabled,
      titleSearchMode: provider.titleSearchMode,
      coverSearchEnabled: provider.coverSearchEnabled,
      priority: provider.priority,
      updatedAt: new Date(),
    }));

  if (values.length > 0) {
    await db
      .insert(providerSettings)
      .values(values)
      .onConflictDoUpdate({
        target: [providerSettings.mediaType, providerSettings.providerCode],
        set: {
          enabled: sql`excluded.enabled`,
          titleSearchMode: sql`excluded.title_search_mode`,
          coverSearchEnabled: sql`excluded.cover_search_enabled`,
          priority: sql`excluded.priority`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  return getCoverProviderSettings();
}

export async function getCoverProviderRateLimits(transaction?: DbTransaction): Promise<CoverProviderRateLimitValue[]> {
  const rows = await (transaction ?? db)
    .select({
      providerCode: providerRateLimits.providerCode,
      searchesPerDay: providerRateLimits.searchesPerDay,
      backgroundRequestsPerDay: providerRateLimits.backgroundRequestsPerDay,
      backgroundRequestsPerSecond: providerRateLimits.backgroundRequestsPerSecond,
      httpIntervalSeconds: providerRateLimits.httpIntervalSeconds,
    })
    .from(providerRateLimits);
  const rowsByProviderCode = new Map(
    rows
      .filter((row) => isKnownProviderCode(row.providerCode))
      .map((row) => [row.providerCode, row]),
  );

  return [...new Set(getKnownProviderCodes())].map((providerCode) => {
    const row = rowsByProviderCode.get(providerCode);
    return {
      providerCode,
      httpIntervalSeconds: resolveMusicBrainzHttpIntervalSeconds(row?.httpIntervalSeconds),
      searchesPerDay: row?.searchesPerDay ?? DEFAULT_PROVIDER_SEARCHES_PER_DAY,
      backgroundRequestsPerDay: row?.backgroundRequestsPerDay ?? DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_DAY,
      backgroundRequestsPerSecond: row?.backgroundRequestsPerSecond ?? DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_SECOND,
    };
  });
}

export async function updateCoverProviderRateLimits(
  input: readonly CoverProviderRateLimitValue[],
  transaction?: DbTransaction,
): Promise<CoverProviderRateLimitValue[]> {
  const values = input
    .filter((limit) => isKnownProviderCode(limit.providerCode))
    .map((limit) => ({
      providerCode: limit.providerCode,
      searchesPerDay: limit.searchesPerDay,
      backgroundRequestsPerDay: limit.backgroundRequestsPerDay,
      backgroundRequestsPerSecond: limit.backgroundRequestsPerSecond,
      httpIntervalSeconds: resolveMusicBrainzHttpIntervalSeconds(limit.httpIntervalSeconds),
      updatedAt: new Date(),
    }));

  if (values.length > 0) {
    await (transaction ?? db)
      .insert(providerRateLimits)
      .values(values)
      .onConflictDoUpdate({
        target: providerRateLimits.providerCode,
        set: {
          searchesPerDay: sql`excluded.searches_per_day`,
          backgroundRequestsPerDay: sql`excluded.background_requests_per_day`,
          backgroundRequestsPerSecond: sql`excluded.background_requests_per_second`,
          httpIntervalSeconds: sql`excluded.http_interval_seconds`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  return getCoverProviderRateLimits(transaction);
}

export async function getCoverProviderImageSettings(): Promise<CoverProviderImageSetting[]> {
  const rows = await db.select({
    providerCode: providerImageSettings.providerCode,
    proxyImagesEnabled: providerImageSettings.proxyImagesEnabled,
  }).from(providerImageSettings);
  const rowsByCode = new Map(
    rows.filter((row): row is CoverProviderImageSetting => isKnownProviderCode(row.providerCode))
      .map((row) => [row.providerCode, row]),
  );

  return [...new Set(getKnownProviderCodes())].map((providerCode) => ({
    providerCode,
    proxyImagesEnabled: providerCode === "bgg" || (rowsByCode.get(providerCode)?.proxyImagesEnabled ?? false),
  }));
}

export async function getCoverProviderImageSetting(providerCode: CoverProviderCode) {
  if (providerCode === "bgg") return true;
  const [row] = await db.select({
    proxyImagesEnabled: providerImageSettings.proxyImagesEnabled,
  }).from(providerImageSettings)
    .where(eq(providerImageSettings.providerCode, providerCode))
    .limit(1);

  return row?.proxyImagesEnabled ?? false;
}

export async function updateCoverProviderImageSetting(input: {
  providerCode: CoverProviderCode;
  proxyImagesEnabled: boolean;
  updatedByAdminId: number;
}) {
  await db.insert(providerImageSettings).values({
    ...input,
    proxyImagesEnabled: input.providerCode === "bgg" || input.proxyImagesEnabled,
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: providerImageSettings.providerCode,
    set: {
      proxyImagesEnabled: input.providerCode === "bgg" || input.proxyImagesEnabled,
      updatedByAdminId: input.updatedByAdminId,
      updatedAt: new Date(),
    },
  });
}

export async function getCoverProviderCredentialStatuses(): Promise<
  CoverProviderCredentialStatus[]
> {
  const rows = await db
    .select({
      providerCode: providerCredentials.providerCode,
      keyHint: providerCredentials.keyHint,
      updatedAt: providerCredentials.updatedAt,
    })
    .from(providerCredentials)
    .where(eq(providerCredentials.purpose, "content"));
  const rowsByProviderCode = new Map(
    rows
      .filter((row): row is {
        providerCode: CoverProviderCode;
        keyHint: string;
        updatedAt: Date;
      } => isKnownProviderCode(row.providerCode))
      .map((row) => [row.providerCode, row]),
  );

  return [...new Set(getKnownProviderCodes())].map((providerCode) => {
    const row = rowsByProviderCode.get(providerCode);

    return {
      providerCode,
      hasCredentials: Boolean(row),
      keyHint: providerCode === "musicbrainz" ? null : row?.keyHint ?? null,
      updatedAt: row?.updatedAt ?? null,
    };
  });
}

export async function getMusicBrainzDsn(tx: DbTransaction | typeof db = db) {
  const [row] = await tx
    .select({ encryptedPayload: providerCredentials.encryptedPayload })
    .from(providerCredentials)
    .where(and(
      eq(providerCredentials.purpose, "content"),
      eq(providerCredentials.providerCode, "musicbrainz"),
    ));

  return row ? decryptCoverProviderCredentials(row.encryptedPayload)?.dsn ?? null : null;
}

export async function getCoverProviderCredentialsForSearch() {
  const rows = await db
    .select({
      providerCode: providerCredentials.providerCode,
      encryptedPayload: providerCredentials.encryptedPayload,
    })
    .from(providerCredentials)
    .where(eq(providerCredentials.purpose, "content"));
  const credentials: Partial<Record<CoverProviderCode, Record<string, string>>> = {};

  for (const row of rows) {
    if (row.providerCode === "musicbrainz") {
      credentials.musicbrainz = { configured: "true" };
      continue;
    }
    if (!isKnownProviderCode(row.providerCode)) {
      continue;
    }

    const decrypted = decryptCoverProviderCredentials(row.encryptedPayload);

    if (decrypted) {
      credentials[row.providerCode] = decrypted;
    }
  }

  return credentials;
}

export async function updateCoverProviderCredentials(input: {
  adminId: number;
  providerCode: CoverProviderCode;
  values: Record<string, string>;
}) {
  const parsed = parseCoverProviderCredentials({
    providerCode: input.providerCode,
    values: input.values,
  });

  if (!parsed.ok) {
    return parsed;
  }

  const encryptedPayload = encryptCoverProviderCredentials(parsed.value);

  if (!encryptedPayload) {
    return { ok: false as const, error: "missing-master-key" as const };
  }

  const keyHint = input.providerCode === "musicbrainz" ? "••••" : getCoverProviderCredentialHint(parsed.value);

  await db
    .insert(providerCredentials)
    .values({
      purpose: "content",
      providerCode: input.providerCode,
      encryptedPayload,
      keyHint,
      updatedByAdminId: input.adminId,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [providerCredentials.purpose, providerCredentials.providerCode],
      set: {
        encryptedPayload,
        keyHint,
        updatedByAdminId: input.adminId,
        updatedAt: new Date(),
      },
    });
  await ensureCoverProviderSettingsExistDisabled(input.providerCode);

  return { ok: true as const };
}
