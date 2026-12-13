import { getProviderRequestMode, ProviderRequestDeferredError } from "@/lib/covers/provider-request-budget";
import { normalizeCoverCandidates } from "@/lib/covers/candidates";
import {
  DEFAULT_COVER_CANDIDATE_LIMIT,
  DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS,
  DEFAULT_TMDB_COVER_RESULT_SCAN_LIMIT,
  resolveProviderRequestTimeoutMs,
} from "@/lib/covers/config";
import {
  getCoverProviderDefaultSettings,
  getCoverProviderSettingKey,
  type TitleSearchMode,
} from "@/lib/covers/provider-settings";
import { COVER_PROVIDERS } from "@/lib/covers/providers";
import {
  getAggregatedProviderRequestError,
  type ProviderRequestError,
} from "@/lib/covers/provider-errors";
import { coverProviderRequiresCredentials } from "@/lib/covers/credential-definitions";
import { runWithProviderRequestTimeout } from "@/lib/covers/provider-request-timeout";
import type {
  CoverCandidate,
  CoverProviderCode,
  CoverSearchInput,
  CoverSearchOptions,
  MediaProvider,
  MediaProviderCode,
  MediaTitleCandidate,
  MediaTitleMetadata,
  ProviderSearchOptions,
  TitleSearchInput,
  TitleSearchOptions,
  TitleMetadataInput,
  TitleMetadataOptions,
} from "@/lib/covers/types";
import type { MediaType } from "@/lib/media/types";

export type CoverProviderRuntimeSetting = {
  mediaType: MediaType;
  providerCode: CoverProviderCode;
  enabled?: boolean;
  titleSearchMode?: TitleSearchMode;
  coverSearchEnabled?: boolean;
  priority: number;
};

const DEFAULT_COVER_SEARCH_OPTIONS = {
  candidateLimit: DEFAULT_COVER_CANDIDATE_LIMIT,
  tmdbResultScanLimit: DEFAULT_TMDB_COVER_RESULT_SCAN_LIMIT,
  requestTimeoutMs: DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS,
} satisfies CoverSearchOptions;

const DEFAULT_PROVIDER_SETTINGS = getCoverProviderDefaultSettings();

export type ProviderSearchError = ProviderRequestError;

export type ProviderSearchResult<T> = {
  candidates: T[];
  error: ProviderSearchError | null;
  retryAfterSeconds?: number;
};

function getAggregatedSearchError(errors: readonly ProviderSearchError[]) {
  return getAggregatedProviderRequestError(errors);
}

function getProviderExecutionError(error: unknown): ProviderSearchError {
  if (error instanceof ProviderRequestDeferredError && getProviderRequestMode() === "background") throw error;
  if (error && typeof error === "object" && "code" in error && error.code === "rate-limit-unavailable") return "rate-limit-unavailable";
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    (error.code === "provider-rate-limit" || error.code === "provider-daily-limit")
  ) {
    return error.code as "provider-rate-limit" | "provider-daily-limit";
  }

  return "provider-unavailable";
}

function withProviderRequestTimeout<T>(
  options: ProviderSearchOptions,
  operation: () => Promise<T>,
): Promise<T> {
  return Promise.resolve(
    runWithProviderRequestTimeout(
      resolveProviderRequestTimeoutMs(
        options.requestTimeoutMs ?? DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS,
      ),
      operation,
      options.signal,
    ),
  );
}

async function canSearchProvider(
  providerCode: MediaProviderCode,
  options: ProviderSearchOptions,
): Promise<{ allowed: boolean; error: ProviderSearchError | null }> {
  // MangaUpdates charges quota at the HTTP boundary, after cache lookup.
  if (providerCode === "mangaupdates") return { allowed: true, error: null };
  const result = options.beforeProviderSearch
    ? await options.beforeProviderSearch(providerCode)
    : true;

  if (result === true) return { allowed: true, error: null };
  if (result === "rate-limit-unavailable") {
    return { allowed: false, error: "rate-limit-unavailable" };
  }

  return { allowed: false, error: "provider-daily-limit" };
}

function buildProviderSearchResult<T>(
  candidates: T[],
  errors: readonly ProviderSearchError[],
  retryAfterSeconds?: number,
): ProviderSearchResult<T> {
  return {
    candidates,
    error: candidates.length > 0 ? null : getAggregatedSearchError(errors),
    ...(candidates.length === 0 && retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}

function getProviderSettingsMap(
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
) {
  return new Map(providerSettings.map((setting) => [getCoverProviderSettingKey(setting), setting]));
}

export function getConfiguredCoverProviders(
  mediaType: string,
  providers: readonly MediaProvider[] = COVER_PROVIDERS,
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
) {
  const settingsByProviderCode = getProviderSettingsMap(providerSettings);

  return providers
    .filter((provider) =>
      provider.mediaTypes.some((providerMediaType) => providerMediaType === mediaType),
    )
    .filter((provider) => {
      const setting = settingsByProviderCode.get(
        getCoverProviderSettingKey({ mediaType, providerCode: provider.code }),
      );

      return setting?.enabled ?? true;
    })
    .map((provider, index) => ({
      provider,
      index,
      priority:
        settingsByProviderCode.get(
          getCoverProviderSettingKey({
            mediaType,
            providerCode: provider.code,
          }),
        )?.priority ?? index + 100,
    }))
    .sort((left, right) => left.priority - right.priority || left.index - right.index)
    .map(({ provider }) => provider);
}

export function getCoverProvidersForMediaType(
  mediaType: string,
  providers: readonly MediaProvider[] = COVER_PROVIDERS,
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
) {
  return getConfiguredCoverProviders(mediaType, providers, providerSettings).filter(
    (provider) => {
      const setting = getProviderSettingsMap(providerSettings).get(
        getCoverProviderSettingKey({ mediaType, providerCode: provider.code }),
      );

      return Boolean(
        (provider.searchCoverCandidates || provider.getCoverCandidatesByTitleSource) &&
          (setting?.coverSearchEnabled ?? setting?.enabled ?? true),
      );
    },
  );
}

function getConfiguredTitleProvidersForMediaType(
  mediaType: string,
  providers: readonly MediaProvider[] = COVER_PROVIDERS,
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
) {
  const settings = getProviderSettingsMap(providerSettings);

  return getConfiguredCoverProviders(mediaType, providers, providerSettings)
    .filter((provider) => provider.searchTitleCandidates)
    .map((provider) => ({
      provider,
      mode:
        settings.get(getCoverProviderSettingKey({ mediaType, providerCode: provider.code }))
          ?.titleSearchMode ??
        (settings.get(getCoverProviderSettingKey({ mediaType, providerCode: provider.code }))
          ?.enabled === false
          ? "off"
          : "parallel"),
    }))
    .filter(({ mode }) => mode !== "off");
}

export function getTitleProvidersForMediaType(
  mediaType: string,
  providers: readonly MediaProvider[] = COVER_PROVIDERS,
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
) {
  return getConfiguredTitleProvidersForMediaType(
    mediaType,
    providers,
    providerSettings,
  ).map(({ provider }) => provider);
}

export function getMetadataProviderForMediaType(
  mediaType: string,
  providerCode: MediaProviderCode,
  providers: readonly MediaProvider[] = COVER_PROVIDERS,
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
) {
  const setting = getProviderSettingsMap(providerSettings).get(
    getCoverProviderSettingKey({ mediaType, providerCode }),
  );

  if (setting?.titleSearchMode === "off" || (!setting?.titleSearchMode && setting?.enabled === false)) {
    return undefined;
  }

  return getConfiguredCoverProviders(mediaType, providers, providerSettings).find(
    (provider) => provider.code === providerCode && provider.getTitleMetadata,
  );
}

export async function searchCoverCandidates(
  input: CoverSearchInput,
  providers: readonly MediaProvider[] = COVER_PROVIDERS,
  options: CoverSearchOptions = DEFAULT_COVER_SEARCH_OPTIONS,
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
) {
  const errors: ProviderSearchError[] = [];
  let retryAfterSeconds: number | undefined;

  if (input.titleSource) {
    const configuredProviders = getCoverProvidersForMediaType(
      input.mediaType,
      providers,
      providerSettings,
    );
    const provider = configuredProviders.find(
      (candidate) => candidate.code === input.titleSource?.provider,
    );

    const titleSource: TitleMetadataInput = {
      ...input.titleSource,
      mediaType: input.mediaType,
    };
    const supplementalProviders = configuredProviders.filter(
      (candidate) => candidate.code !== titleSource.provider &&
        candidate.getCoverCandidatesByTitleSource &&
        candidate.supportsTitleSource?.(titleSource),
    );

    if (supplementalProviders.length > 0) {
      const selectedProviders = configuredProviders.filter(
        (candidate) => (candidate === provider || supplementalProviders.includes(candidate)) &&
          candidate.getCoverCandidatesByTitleSource &&
          (!coverProviderRequiresCredentials(candidate.code) ||
            options.providerCredentials?.[candidate.code]),
      );
      const results = await Promise.allSettled(selectedProviders.map(async (candidate) => {
        const permission = await canSearchProvider(candidate.code, options);
        if (!permission.allowed) return { candidates: [], error: permission.error };
        return {
          candidates: await withProviderRequestTimeout(options, () =>
            candidate.getCoverCandidatesByTitleSource!(input, options),
          ),
          error: null,
        };
      }));

      for (const result of results) {
        if (result.status === "rejected") {
          errors.push(getProviderExecutionError(result.reason));
          retryAfterSeconds = getRetryAfterSeconds(result.reason) ?? retryAfterSeconds;
        } else if (result.value.error) {
          errors.push(result.value.error);
        }
      }
      const candidates = normalizeCoverCandidates(results.flatMap((result) =>
        result.status === "fulfilled" ? result.value.candidates : [],
      )).slice(0, options.candidateLimit);
      return buildProviderSearchResult(candidates, errors, retryAfterSeconds);
    }

    const canUseExactProvider = Boolean(
      provider?.getCoverCandidatesByTitleSource &&
        (!coverProviderRequiresCredentials(provider.code) ||
          options.providerCredentials?.[provider.code]),
    );

    if (input.mediaType !== "anime" && (!provider || !canUseExactProvider)) {
      return buildProviderSearchResult([], errors);
    }

    const exactPermission = provider && canUseExactProvider
      ? await canSearchProvider(provider.code, options)
      : { allowed: false, error: null };
    const canSearch = canUseExactProvider && exactPermission.allowed;

    if (exactPermission.error) errors.push(exactPermission.error);

    if (input.mediaType !== "anime" && !canSearch) {
      return buildProviderSearchResult([], errors);
    }

    let exactCandidates: CoverCandidate[] = [];

    if (provider?.getCoverCandidatesByTitleSource && canSearch) {
      try {
        exactCandidates = normalizeCoverCandidates(
          await withProviderRequestTimeout(options, () =>
            provider.getCoverCandidatesByTitleSource!(input, options),
          ),
        ).slice(0, options.candidateLimit);
      } catch (error) {
        retryAfterSeconds = getRetryAfterSeconds(error) ?? retryAfterSeconds;
        errors.push(getProviderExecutionError(error));
        exactCandidates = [];
      }
    }

    if (input.mediaType !== "anime" || exactCandidates.length >= options.candidateLimit) {
      return buildProviderSearchResult(exactCandidates, errors, retryAfterSeconds);
    }

    let candidates = exactCandidates;

    for (const fallbackProvider of configuredProviders) {
      if (
        fallbackProvider.code === input.titleSource.provider ||
        !fallbackProvider.searchCoverCandidates ||
        (coverProviderRequiresCredentials(fallbackProvider.code) &&
          !options.providerCredentials?.[fallbackProvider.code])
      ) {
        continue;
      }

      const fallbackPermission = await canSearchProvider(fallbackProvider.code, options);

      if (!fallbackPermission.allowed) {
        if (fallbackPermission.error) errors.push(fallbackPermission.error);
        continue;
      }

      try {
        const fallbackCandidates = await withProviderRequestTimeout(options, () =>
          fallbackProvider.searchCoverCandidates!(
            input,
            {
              ...options,
              candidateLimit: options.candidateLimit - candidates.length,
            },
          ),
        );

        candidates = normalizeCoverCandidates([...candidates, ...fallbackCandidates]).slice(
          0,
          options.candidateLimit,
        );
      } catch (error) {
        retryAfterSeconds = getRetryAfterSeconds(error) ?? retryAfterSeconds;
        errors.push(getProviderExecutionError(error));
        continue;
      }

      if (candidates.length >= options.candidateLimit) {
        break;
      }
    }

    return buildProviderSearchResult(candidates, errors, retryAfterSeconds);
  }

  const normalizedTitle = input.title.trim();
  const normalizedOriginalTitle = input.originalTitle?.trim() || null;

  if (!normalizedTitle && !normalizedOriginalTitle) {
    return buildProviderSearchResult([], errors);
  }

  const settledResults = await Promise.allSettled(
    getCoverProvidersForMediaType(input.mediaType, providers, providerSettings)
      .filter(
        (provider) =>
          !coverProviderRequiresCredentials(provider.code) ||
          Boolean(options.providerCredentials?.[provider.code]),
      )
      .map(async (provider) => {
        const searchCoverCandidates = provider.searchCoverCandidates;
        const permission = await canSearchProvider(provider.code, options);

        if (!permission.allowed || !searchCoverCandidates) {
          return { candidates: [], error: permission.error };
        }

        return {
          candidates: await withProviderRequestTimeout(options, () =>
            searchCoverCandidates(
              {
                ...input,
                title: normalizedTitle,
                originalTitle: normalizedOriginalTitle,
              },
              options,
            ),
          ),
          error: null,
        };
      }),
  );

  const candidates = normalizeCoverCandidates(
    settledResults.flatMap((result) =>
      result.status === "fulfilled" ? result.value.candidates : [],
    ),
  ).slice(0, options.candidateLimit);
  const settledErrors = settledResults.flatMap((result) =>
    result.status === "rejected"
      ? [getProviderExecutionError(result.reason)]
      : result.value.error
        ? [result.value.error]
        : [],
  );

  for (const result of settledResults) {
    if (result.status === "rejected") retryAfterSeconds = getRetryAfterSeconds(result.reason) ?? retryAfterSeconds;
  }
  return buildProviderSearchResult(candidates, settledErrors, retryAfterSeconds);
}

function normalizeTitleCandidates(candidates: MediaTitleCandidate[]) {
  const seen = new Set<string>();
  const normalized: MediaTitleCandidate[] = [];

  for (const candidate of candidates) {
    const title = candidate.title.trim();
    const originalTitle = candidate.originalTitle?.trim() || null;
    const identity = `${candidate.provider}:${candidate.externalId}`;

    if (!title || seen.has(identity)) {
      continue;
    }

    seen.add(identity);
    normalized.push({
      ...candidate,
      title,
      originalTitle,
      description: candidate.description?.trim() || null,
    });
  }

  return normalized;
}

export async function searchTitleCandidates(
  input: TitleSearchInput,
  providers: readonly MediaProvider[] = COVER_PROVIDERS,
  options: TitleSearchOptions = DEFAULT_COVER_SEARCH_OPTIONS,
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
) {
  const errors: ProviderSearchError[] = [];
  let retryAfterSeconds: number | undefined;
  const query = input.query.trim();

  if (!query) {
    return buildProviderSearchResult([], errors);
  }

  const configuredProviders = getConfiguredTitleProvidersForMediaType(
    input.mediaType,
    providers,
    providerSettings,
  ).filter(
    ({ provider }) =>
      !coverProviderRequiresCredentials(provider.code) ||
      Boolean(options.providerCredentials?.[provider.code]),
  );
  const parallelResults = await Promise.allSettled(
    configuredProviders
      .filter(({ mode }) => mode === "parallel")
      .filter(
        ({ provider }) =>
          !coverProviderRequiresCredentials(provider.code) ||
          Boolean(options.providerCredentials?.[provider.code]),
      )
      .map(async ({ provider }) => {
        const permission = await canSearchProvider(provider.code, options);

        if (!permission.allowed || !provider.searchTitleCandidates) {
          return { candidates: [], error: permission.error };
        }

        return {
          candidates: await withProviderRequestTimeout(options, () =>
            provider.searchTitleCandidates!({ ...input, query }, options),
          ),
          error: null,
        };
      }),
  );

  const parallelCandidates = normalizeTitleCandidates(
    parallelResults.flatMap((result) =>
      result.status === "fulfilled" ? result.value.candidates : [],
    ),
  );
  errors.push(
    ...parallelResults.flatMap((result) =>
      result.status === "rejected"
        ? [getProviderExecutionError(result.reason)]
        : result.value.error
          ? [result.value.error]
          : [],
    ),
  );
  for (const result of parallelResults) {
    if (result.status === "rejected") retryAfterSeconds = getRetryAfterSeconds(result.reason) ?? retryAfterSeconds;
  }

  if (parallelCandidates.length > 0) {
    return buildProviderSearchResult(
      parallelCandidates.slice(0, options.candidateLimit),
      errors,
    );
  }

  for (const { provider } of configuredProviders.filter(({ mode }) => mode === "fallback")) {
    const permission = await canSearchProvider(provider.code, options);

    if (!permission.allowed || !provider.searchTitleCandidates) {
      if (permission.error) errors.push(permission.error);
      continue;
    }

    try {
      const candidates = normalizeTitleCandidates(
        await withProviderRequestTimeout(options, () =>
          provider.searchTitleCandidates!({ ...input, query }, options),
        ),
      );

      if (candidates.length > 0) {
        return buildProviderSearchResult(candidates.slice(0, options.candidateLimit), errors);
      }
    } catch (error) {
      retryAfterSeconds = getRetryAfterSeconds(error) ?? retryAfterSeconds;
      errors.push(getProviderExecutionError(error));
      continue;
    }
  }

  return buildProviderSearchResult([], errors, retryAfterSeconds);
}

function normalizeTitleMetadata(metadata: MediaTitleMetadata | null) {
  if (!metadata) {
    return null;
  }

  const facts = Object.fromEntries(
    Object.entries(metadata.facts).filter(([key, value]) => {
      // A complete empty participant list is meaningful: it removes old provider links.
      if ((key === "bggCreators" || key === "fantlabAuthors" || key === "gameCompanyReferences") && Array.isArray(value)) return true;
      if (value === null || value === undefined) {
        return false;
      }

      if (typeof value === "string") {
        return value.trim().length > 0;
      }

      if (Array.isArray(value)) {
        return value.length > 0;
      }

      return true;
    }),
  );

  if (Object.keys(facts).length === 0 && !metadata.fields && !metadata.genreFacts) {
    return null;
  }

  return {
    ...metadata,
    facts,
  };
}

export async function getTitleMetadata(
  input: TitleMetadataInput,
  providers: readonly MediaProvider[] = COVER_PROVIDERS,
  options: TitleMetadataOptions = DEFAULT_COVER_SEARCH_OPTIONS,
  providerSettings: readonly CoverProviderRuntimeSetting[] = DEFAULT_PROVIDER_SETTINGS,
): Promise<{ metadata: MediaTitleMetadata | null; error: ProviderSearchError | null; retryAfterSeconds?: number }> {
  const provider = getMetadataProviderForMediaType(
    input.mediaType,
    input.provider,
    providers,
    providerSettings,
  );

  if (
    !provider?.getTitleMetadata ||
    (coverProviderRequiresCredentials(provider.code) &&
      !options.providerCredentials?.[provider.code])
  ) {
    return { metadata: null, error: null };
  }

  // Connected book adapters persist full responses and reserve quota for every
  // HTTP request, including Open Library author dependencies.
  if (providers === COVER_PROVIDERS && ((input.mediaType === "manga" && input.provider === "mangaupdates") || (input.mediaType === "anime" && input.provider === "anilist") || (input.mediaType === "book" && ["fantlab", "google-books", "open-library"].includes(input.provider)) || (["film", "series"].includes(input.mediaType) && input.provider === "tmdb") || (input.mediaType === "comic" && input.provider === "comic-vine") || (input.mediaType === "roblox" && input.provider === "roblox"))) {
    try {
      const fetchMetadata = input.mediaType === "manga"
        ? (await import("@/lib/providers/mangaupdates-service")).fetchMangaUpdatesMetadata
        : input.mediaType === "anime"
        ? (await import("@/lib/providers/anilist-metadata-service")).fetchAniListMetadata
        : input.mediaType === "roblox"
        ? (await import("@/lib/providers/roblox-service")).fetchRobloxMetadata
        : input.mediaType === "comic"
        ? (await import("@/lib/providers/comic-vine-service")).fetchComicVineMetadata
        : input.mediaType === "series"
        ? (await import("@/lib/providers/tmdb-series-service")).fetchTmdbSeriesMetadata
        : input.mediaType === "film"
        ? (await import("@/lib/providers/tmdb-film-service")).fetchTmdbFilmMetadata
        : (await import("@/lib/providers/book-service")).fetchBookMetadata;
      const metadata = await withProviderRequestTimeout(options,()=>fetchMetadata(input, options));
      return { metadata: ["film", "series"].includes(input.mediaType) ? normalizeTitleMetadata(metadata) : metadata, error: null };
    } catch (error) {
      if (error instanceof ProviderRequestDeferredError && getProviderRequestMode() === "background") throw error;
      const message = error instanceof Error ? error.message : "";
      if (message === "provider-daily-limit" || message === "rate-limit-unavailable") return {metadata:null,error:message};
      const retryAfterSeconds = getRetryAfterSeconds(error);
      return {metadata:null,error:getProviderExecutionError(error),...(retryAfterSeconds!==undefined?{retryAfterSeconds}:{})};
    }
  }
  const permission = await canSearchProvider(provider.code, options);

  if (!permission.allowed) {
    return { metadata: null, error: permission.error };
  }

  try {
    const metadata = normalizeTitleMetadata(await withProviderRequestTimeout(options, () => provider.getTitleMetadata!(input, options)));
    if (metadata && providers === COVER_PROVIDERS && input.mediaType === "anime" && ["anilist", "jikan"].includes(input.provider)
      && getMetadataProviderForMediaType("anime", "anilist", providers, providerSettings)) {
      const { fetchAniListCreatorSnapshot } = await import("@/lib/providers/anilist-creators-service");
      metadata.snapshotReferences = await withProviderRequestTimeout(options, () => fetchAniListCreatorSnapshot(input, options));
    }
    return { metadata, error: null };
  } catch (error) {
    if (error instanceof ProviderRequestDeferredError && getProviderRequestMode() === "background") throw error;
    if (error instanceof Error && (error.message === "provider-daily-limit" || error.message === "rate-limit-unavailable")) return { metadata: null, error: error.message };
    const retryAfterSeconds = getRetryAfterSeconds(error);
    return { metadata: null, error: getProviderExecutionError(error), ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) };
  }
}

function getRetryAfterSeconds(error: unknown): number | undefined {
  if (error && typeof error === "object" && "retryAfterSeconds" in error && typeof error.retryAfterSeconds === "number" && Number.isFinite(error.retryAfterSeconds)) {
    return Math.max(1, Math.ceil(error.retryAfterSeconds));
  }
}
