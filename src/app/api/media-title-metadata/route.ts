import { NextResponse } from "next/server";

import {
  getCoverProviderCredentialsForSearch,
  getCoverProviderRateLimits,
  getCoverProviderSettings,
  getCoverSettings,
} from "@/db/queries/cover-settings";
import { getCurrentAdminUser } from "@/lib/auth/admin-auth";
import { getCurrentAuthor, getPersonalDataConsentDenial } from "@/lib/auth/author-auth";
import { getAccessibleMediaTypeCodes } from "@/db/queries/media-types";
import {
  checkAuthorCoverSearchRateLimit,
  createProviderCoverSearchRateLimiter,
} from "@/lib/covers/rate-limits";
import { getTitleMetadata } from "@/lib/covers/registry";
import { isCoverProviderCode } from "@/lib/covers/types";
import { createMediaMetadataCandidateToken, createMediaTitleSourceToken } from "@/lib/media/metadata-candidates";
import { isMediaTypeCode } from "@/lib/media/types";
import { resolveProviderGenres } from "@/db/queries/media-item-genres";
import { getGenreReplacementFranchiseIds } from "@/db/queries/genres";

type MediaTitleMetadataRequestBody = {
  enrichTitleFields?: unknown;
  externalId?: unknown;
  mediaType?: unknown;
  provider?: unknown;
};

function normalizeOptionalString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  const consentDenial = (await getCurrentAdminUser()) ? null : await getPersonalDataConsentDenial();
  if (consentDenial) return consentDenial;
  const [adminUser, author] = await Promise.all([getCurrentAdminUser(), getCurrentAuthor()]);

  if (!adminUser && !author) {
    return NextResponse.json({ metadata: null }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as MediaTitleMetadataRequestBody;
  const provider = normalizeOptionalString(body.provider);
  const externalId = normalizeOptionalString(body.externalId);
  const mediaType = normalizeOptionalString(body.mediaType);

  if (
    !provider ||
    !externalId ||
    !mediaType ||
    !isCoverProviderCode(provider) ||
    !isMediaTypeCode(mediaType)
  ) {
    return NextResponse.json({ metadata: null });
  }

  if (
    author &&
    !adminUser &&
    !(await getAccessibleMediaTypeCodes(author.id)).includes(mediaType)
  ) {
    return NextResponse.json({ metadata: null }, { status: 403 });
  }

  if (author && !adminUser) {
    const rateLimit = await checkAuthorCoverSearchRateLimit(author);

    if (!rateLimit.ok) {
      return NextResponse.json(
        {
          error: rateLimit.error,
          metadata: null,
          retryAfterSeconds: rateLimit.retryAfterSeconds,
        },
        { status: rateLimit.status },
      );
    }
  }

  const [coverSettings, providerSettings, providerRateLimits, providerCredentials] =
    await Promise.all([
      getCoverSettings(),
      getCoverProviderSettings(),
      getCoverProviderRateLimits(),
      getCoverProviderCredentialsForSearch(),
    ]);
  const providerRateLimiter = createProviderCoverSearchRateLimiter(providerRateLimits);
  const result = await getTitleMetadata(
    {
      provider,
      externalId,
      mediaType,
    },
    undefined,
    {
      candidateLimit: coverSettings.candidateLimit,
      tmdbResultScanLimit: coverSettings.tmdbResultScanLimit,
      requestTimeoutMs: coverSettings.providerRequestTimeoutMs,
      signal: request.signal,
      providerResponseMaxMib: coverSettings.providerResponseMaxMib,
      providerCredentials,
      beforeProviderSearch: providerRateLimiter.canSearchProvider,
      enrichTitleFields: body.enrichTitleFields === true,
    },
    providerSettings,
  );

  if (result.error) {
    return NextResponse.json(
      {
        error: result.error,
        metadata: null,
      },
      {
        status: result.error === "provider-daily-limit" || result.error === "provider-rate-limit" ? 429 : 503,
        headers: result.error === "provider-rate-limit" ? { "retry-after": String(result.retryAfterSeconds ?? 60) } : undefined,
      },
    );
  }

  const normalized = result.metadata
    ? await resolveProviderGenres({ facts: result.metadata.genreFacts ?? result.metadata.facts, provider: result.metadata.provider, mediaType })
    : null;
  const suggestedFranchiseIds = await getGenreReplacementFranchiseIds(normalized?.genres.map((genre) => genre.id) ?? []);
  return NextResponse.json({
    metadata: result.metadata
      ? {
          facts: result.metadata.facts,
          genres: normalized?.genres ?? [],
          suggestedFranchiseIds,
          fields: result.metadata.fields,
          titleSourceToken: result.metadata.provider === "bgg" && result.metadata.fields?.title
            ? createMediaTitleSourceToken({
                provider: "bgg", externalId: result.metadata.externalId, mediaType,
                ...result.metadata.fields, title: result.metadata.fields.title,
                sourceUrl: result.metadata.sourceUrl,
              }) : undefined,
          sourceProvider: result.metadata.provider,
          sourceExternalId: result.metadata.externalId,
          sourceUrl: result.metadata.sourceUrl,
          metadataCandidateToken: createMediaMetadataCandidateToken({
            provider: result.metadata.provider,
            externalId: result.metadata.externalId,
            sourceUrl: result.metadata.sourceUrl,
            snapshotReferences: result.metadata.snapshotReferences,
            facts: result.metadata.snapshotReferences ? {} : result.metadata.facts,
            mediaType,
          }),
        }
      : null,
  });
}
