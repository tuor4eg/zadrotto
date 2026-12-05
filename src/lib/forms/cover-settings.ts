import { MUSICBRAINZ_HTTP_INTERVAL_SECONDS } from "@/lib/providers/musicbrainz-http-settings";
import {
  DEFAULT_COVER_CANDIDATE_LIMIT,
  DEFAULT_COVER_MAX_BYTES,
  DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_DAY,
  DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_SECOND,
  DEFAULT_PROVIDER_RESPONSE_MAX_MIB,
  DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS,
  DEFAULT_TMDB_COVER_RESULT_SCAN_LIMIT,
  MAX_PROVIDER_RESPONSE_MIB,
  MAX_PROVIDER_REQUEST_TIMEOUT_MS,
  MIN_PROVIDER_REQUEST_TIMEOUT_MS,
} from "@/lib/covers/config";
import {
  getCoverProviderDefaultSettings,
  getCoverProviderSettingKey,
  TITLE_SEARCH_MODES,
  type TitleSearchMode,
} from "@/lib/covers/provider-settings";
import type { CoverProviderCode } from "@/lib/covers/types";
import type { MediaType } from "@/lib/media/types";

const BYTES_IN_MEGABYTE = 1024 * 1024;
const CANDIDATE_LIMIT_MIN = 1;
const CANDIDATE_LIMIT_MAX = 32;
const TMDB_SCAN_LIMIT_MIN = 1;
const TMDB_SCAN_LIMIT_MAX = 10;
const COVER_MAX_MEGABYTES_MIN = 1;
const COVER_MAX_MEGABYTES_MAX = 25;
const PROVIDER_PRIORITY_MIN = 1;
const PROVIDER_PRIORITY_MAX = 999;
const PROVIDER_DAILY_LIMIT_MIN = 1;
const PROVIDER_DAILY_LIMIT_MAX = 100000;
const PROVIDER_REQUEST_TIMEOUT_SECONDS_MIN = MIN_PROVIDER_REQUEST_TIMEOUT_MS / 1000;
const PROVIDER_REQUEST_TIMEOUT_SECONDS_MAX = MAX_PROVIDER_REQUEST_TIMEOUT_MS / 1000;
const PROVIDER_REQUEST_TIMEOUT_SECONDS_DEFAULT = DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS / 1000;

export type CoverSettingsFormInput = {
  candidateLimit: number;
  tmdbResultScanLimit: number;
  coverMaxBytes: number;
  providerResponseMaxMib: number;
  providerRequestTimeoutMs: number;
};

export type CoverProviderSettingsFormInput = {
  mediaType: MediaType;
  providerCode: CoverProviderCode;
  enabled: boolean;
  titleSearchMode: TitleSearchMode;
  coverSearchEnabled: boolean;
  priority: number;
};

export type CoverProviderRateLimitFormInput = {
  providerCode: CoverProviderCode;
  searchesPerDay: number;
  backgroundRequestsPerDay: number;
  backgroundRequestsPerSecond: number;
  httpIntervalSeconds?: number;
};

export const COVER_SETTINGS_ERROR_MESSAGES = {
  "invalid-limit": "Проверь числовые настройки внешних запросов и обложек.",
  "invalid-provider": "Проверь настройки провайдеров обложек.",
} as const;

function parseBoundedInteger(input: {
  value: string;
  min: number;
  max: number;
}) {
  const normalizedValue = input.value.trim();

  if (!/^\d+$/.test(normalizedValue)) {
    return { ok: false as const };
  }

  const parsedValue = Number(normalizedValue);

  return Number.isSafeInteger(parsedValue) &&
    parsedValue >= input.min &&
    parsedValue <= input.max
    ? { ok: true as const, value: parsedValue }
    : { ok: false as const };
}

export function formatCoverMaxMegabytes(maxCoverBytes: number) {
  return String(Math.max(1, Math.floor(maxCoverBytes / BYTES_IN_MEGABYTE)));
}

export function formatProviderRequestTimeoutSeconds(timeoutMs: number) {
  return String(Math.max(1, Math.round(timeoutMs / 1000)));
}

export function parseCoverSettingsFormInput(input: {
  candidateLimit: string;
  tmdbResultScanLimit: string;
  coverMaxMegabytes: string;
  providerResponseMaxMib: string;
  providerRequestTimeoutSeconds: string;
}) {
  const candidateLimit = parseBoundedInteger({
    value: input.candidateLimit,
    min: CANDIDATE_LIMIT_MIN,
    max: CANDIDATE_LIMIT_MAX,
  });
  const tmdbResultScanLimit = parseBoundedInteger({
    value: input.tmdbResultScanLimit,
    min: TMDB_SCAN_LIMIT_MIN,
    max: TMDB_SCAN_LIMIT_MAX,
  });
  const coverMaxMegabytes = parseBoundedInteger({
    value: input.coverMaxMegabytes,
    min: COVER_MAX_MEGABYTES_MIN,
    max: COVER_MAX_MEGABYTES_MAX,
  });
  const providerResponseMaxMib = parseBoundedInteger({
    value: input.providerResponseMaxMib,
    min: 1,
    max: MAX_PROVIDER_RESPONSE_MIB,
  });
  const providerRequestTimeoutSeconds = parseBoundedInteger({
    value: input.providerRequestTimeoutSeconds,
    min: PROVIDER_REQUEST_TIMEOUT_SECONDS_MIN,
    max: PROVIDER_REQUEST_TIMEOUT_SECONDS_MAX,
  });

  if (
    !candidateLimit.ok ||
    !tmdbResultScanLimit.ok ||
    !coverMaxMegabytes.ok ||
    !providerResponseMaxMib.ok ||
    !providerRequestTimeoutSeconds.ok
  ) {
    return { ok: false as const, error: "invalid-limit" as const };
  }

  const coverMaxBytes = coverMaxMegabytes.value * BYTES_IN_MEGABYTE;
  const providerRequestTimeoutMs = providerRequestTimeoutSeconds.value * 1000;

  if (!Number.isSafeInteger(coverMaxBytes) || !Number.isSafeInteger(providerRequestTimeoutMs)) {
    return { ok: false as const, error: "invalid-limit" as const };
  }

  return {
    ok: true as const,
    value: {
      candidateLimit: candidateLimit.value,
      tmdbResultScanLimit: tmdbResultScanLimit.value,
      coverMaxBytes,
      providerResponseMaxMib: providerResponseMaxMib.value,
      providerRequestTimeoutMs,
    } satisfies CoverSettingsFormInput,
  };
}

export function parseCoverProviderSettingsFormInput(formData: FormData) {
  const defaultSettings = getCoverProviderDefaultSettings();
  const knownSettingKeys = defaultSettings.map((setting) => getCoverProviderSettingKey(setting));
  const selectedSettingKeys = formData
    .getAll("providerSettingKey")
    .filter((value): value is string =>
      typeof value === "string" && knownSettingKeys.some((key) => key === value),
    );

  if (selectedSettingKeys.length !== knownSettingKeys.length) {
    return { ok: false as const, error: "invalid-provider" as const };
  }

  const settings: CoverProviderSettingsFormInput[] = [];

  for (const provider of defaultSettings) {
    const settingKey = getCoverProviderSettingKey(provider);
    const priority = parseBoundedInteger({
      value: String(formData.get(`providerPriority:${settingKey}`) ?? ""),
      min: PROVIDER_PRIORITY_MIN,
      max: PROVIDER_PRIORITY_MAX,
    });

    if (!priority.ok) {
      return { ok: false as const, error: "invalid-provider" as const };
    }

    const rawTitleSearchMode = formData.get(`providerTitleSearchMode:${settingKey}`);
    const titleSearchMode =
      typeof rawTitleSearchMode === "string"
        ? TITLE_SEARCH_MODES.find((mode) => mode === rawTitleSearchMode)
        : undefined;

    if (!titleSearchMode) {
      return { ok: false as const, error: "invalid-provider" as const };
    }

    const coverSearchEnabled =
      formData.get(`providerCoverSearchEnabled:${settingKey}`) === "1";

    settings.push({
      mediaType: provider.mediaType,
      providerCode: provider.providerCode,
      enabled: formData.get(`providerEnabled:${settingKey}`) === "1",
      titleSearchMode,
      coverSearchEnabled,
      priority: priority.value,
    });
  }

  return {
    ok: true as const,
    value: settings,
  };
}

export function parseCoverProviderRateLimitsFormInput(formData: FormData) {
  const providerCodes = [...new Set(getCoverProviderDefaultSettings().map(
    (setting) => setting.providerCode,
  ))];
  const limits: CoverProviderRateLimitFormInput[] = [];

  for (const providerCode of providerCodes) {
    const searchesPerDay = parseBoundedInteger({
      value: String(formData.get(`providerSearchesPerDay:${providerCode}`) ?? ""),
      min: PROVIDER_DAILY_LIMIT_MIN,
      max: PROVIDER_DAILY_LIMIT_MAX,
    });
    const backgroundRequestsPerDay = parseBoundedInteger({
      value: String(formData.get(`providerBackgroundRequestsPerDay:${providerCode}`) ?? ""),
      ...COVER_SETTINGS_FORM_LIMITS.providerBackgroundRequestsPerDay,
    });
    const backgroundRequestsPerSecond = parseBoundedInteger({
      value: String(formData.get(`providerBackgroundRequestsPerSecond:${providerCode}`) ?? ""),
      ...COVER_SETTINGS_FORM_LIMITS.providerBackgroundRequestsPerSecond,
    });

    if (!searchesPerDay.ok || !backgroundRequestsPerDay.ok || !backgroundRequestsPerSecond.ok) {
      return { ok: false as const, error: "invalid-limit" as const };
    }

    const interval = providerCode === "musicbrainz" ? parseBoundedInteger({
      value: String(formData.get("musicbrainzHttpIntervalSeconds") ?? MUSICBRAINZ_HTTP_INTERVAL_SECONDS.defaultValue),
      min: MUSICBRAINZ_HTTP_INTERVAL_SECONDS.min,
      max: MUSICBRAINZ_HTTP_INTERVAL_SECONDS.max,
    }) : null;
    if (interval && !interval.ok) return { ok: false as const, error: "invalid-limit" as const };
    limits.push({
      providerCode,
      searchesPerDay: searchesPerDay.value,
      backgroundRequestsPerDay: backgroundRequestsPerDay.value,
      backgroundRequestsPerSecond: backgroundRequestsPerSecond.value,
      ...(interval?.ok ? { httpIntervalSeconds: interval.value } : {}),
    });
  }

  return {
    ok: true as const,
    value: limits,
  };
}

export const COVER_SETTINGS_FORM_LIMITS = {
  candidateLimit: {
    min: CANDIDATE_LIMIT_MIN,
    max: CANDIDATE_LIMIT_MAX,
    defaultValue: DEFAULT_COVER_CANDIDATE_LIMIT,
  },
  tmdbResultScanLimit: {
    min: TMDB_SCAN_LIMIT_MIN,
    max: TMDB_SCAN_LIMIT_MAX,
    defaultValue: DEFAULT_TMDB_COVER_RESULT_SCAN_LIMIT,
  },
  coverMaxMegabytes: {
    min: COVER_MAX_MEGABYTES_MIN,
    max: COVER_MAX_MEGABYTES_MAX,
    defaultValue: DEFAULT_COVER_MAX_BYTES / BYTES_IN_MEGABYTE,
  },
  providerResponseMaxMib: { min: 1, max: MAX_PROVIDER_RESPONSE_MIB, defaultValue: DEFAULT_PROVIDER_RESPONSE_MAX_MIB },
  providerRequestTimeoutSeconds: {
    min: PROVIDER_REQUEST_TIMEOUT_SECONDS_MIN,
    max: PROVIDER_REQUEST_TIMEOUT_SECONDS_MAX,
    defaultValue: PROVIDER_REQUEST_TIMEOUT_SECONDS_DEFAULT,
  },
  providerSearchesPerDay: {
    min: PROVIDER_DAILY_LIMIT_MIN,
    max: PROVIDER_DAILY_LIMIT_MAX,
    defaultValue: 1000,
  },
  providerBackgroundRequestsPerDay: {
    min: 0,
    max: PROVIDER_DAILY_LIMIT_MAX,
    defaultValue: DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_DAY,
  },
  providerBackgroundRequestsPerSecond: {
    min: 0,
    max: 1000,
    defaultValue: DEFAULT_PROVIDER_BACKGROUND_REQUESTS_PER_SECOND,
  },
} as const;
