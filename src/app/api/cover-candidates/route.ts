import { NextResponse } from "next/server";

import {
  getCoverProviderCredentialsForSearch,
  getCoverProviderRateLimits,
  getCoverProviderSettings,
  getCoverProviderImageSettings,
  getCoverSettings,
} from "@/db/queries/cover-settings";
import { getCurrentAdminUser } from "@/lib/auth/admin-auth";
import { getCurrentAuthor, getPersonalDataConsentDenial } from "@/lib/auth/author-auth";
import { getAccessibleMediaTypeCodes } from "@/db/queries/media-types";
import { createCoverCandidateToken, getCoverCandidatePreviewUrl } from "@/lib/covers/candidates";
import {
  checkAuthorCoverSearchRateLimit,
  createProviderCoverSearchRateLimiter,
} from "@/lib/covers/rate-limits";
import { searchCoverCandidates } from "@/lib/covers/registry";
import { isCoverProviderCode } from "@/lib/covers/types";
import { getProviderImageRelayUrl } from "@/lib/covers/provider-image-relay";
import { isMediaTypeCode } from "@/lib/media/types";

type CoverCandidatesRequestBody = {
  title?: unknown;
  originalTitle?: unknown;
  mediaType?: unknown;
  releaseYear?: unknown;
  titleSource?: unknown;
};

function normalizeOptionalString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeReleaseYear(value: unknown) {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
    return null;
  }

  const year = typeof value === "number" ? value : Number(value);
  return Number.isInteger(year) && year >= 0 && year <= 9999 ? year : null;
}

function normalizeTitleSource(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const source = value as { provider?: unknown; externalId?: unknown };
  const provider = normalizeOptionalString(source.provider);
  const externalId = normalizeOptionalString(source.externalId);
  return provider && externalId && isCoverProviderCode(provider) ? { provider, externalId } : null;
}

export async function POST(request: Request) {
  const consentDenial = (await getCurrentAdminUser()) ? null : await getPersonalDataConsentDenial();
  if (consentDenial) return consentDenial;
  const [adminUser, author] = await Promise.all([getCurrentAdminUser(), getCurrentAuthor()]);

  if (!adminUser && !author) {
    return NextResponse.json({ candidates: [] }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as CoverCandidatesRequestBody;
  const title = normalizeOptionalString(body.title) ?? "";
  const originalTitle = normalizeOptionalString(body.originalTitle);
  const mediaType = normalizeOptionalString(body.mediaType);
  const titleSource = normalizeTitleSource(body.titleSource);

  if (!mediaType || !isMediaTypeCode(mediaType) || (!titleSource && !title && !originalTitle)) {
    return NextResponse.json({ candidates: [] });
  }

  if (
    author &&
    !adminUser &&
    !(await getAccessibleMediaTypeCodes(author.id)).includes(mediaType)
  ) {
    return NextResponse.json({ candidates: [] }, { status: 403 });
  }

  if (author && !adminUser) {
    const rateLimit = await checkAuthorCoverSearchRateLimit(author);

    if (!rateLimit.ok) {
      return NextResponse.json(
        {
          candidates: [],
          error: rateLimit.error,
          retryAfterSeconds: rateLimit.retryAfterSeconds,
        },
        { status: rateLimit.status },
      );
    }
  }

  const [coverSettings, providerSettings, providerRateLimits, providerCredentials, imageSettings] = await Promise.all([
    getCoverSettings(),
    getCoverProviderSettings(),
    getCoverProviderRateLimits(),
    getCoverProviderCredentialsForSearch(),
    getCoverProviderImageSettings(),
  ]);
  const providerRateLimiter = createProviderCoverSearchRateLimiter(providerRateLimits);
  const result = await searchCoverCandidates(
    {
      title,
      originalTitle,
      mediaType,
      releaseYear: normalizeReleaseYear(body.releaseYear),
      titleSource,
    },
    undefined,
    {
      candidateLimit: coverSettings.candidateLimit,
      tmdbResultScanLimit: coverSettings.tmdbResultScanLimit,
      requestTimeoutMs: coverSettings.providerRequestTimeoutMs,
      signal: request.signal,
      providerCredentials,
      beforeProviderSearch: providerRateLimiter.canSearchProvider,
    },
    providerSettings,
  );

  if (result.error) {
    return NextResponse.json(
      {
        candidates: [],
        error: result.error,
      },
      {
        status: result.error === "provider-daily-limit" || result.error === "provider-rate-limit" ? 429 : 503,
        headers: result.error === "provider-rate-limit" ? { "retry-after": String(result.retryAfterSeconds ?? 60) } : undefined,
      },
    );
  }

  return NextResponse.json({
    candidates: result.candidates.map((candidate) => {
      const trimLogo = mediaType === "music" && candidate.imageType === "logo";
      const previewImageUrl = getCoverCandidatePreviewUrl(candidate, trimLogo);
      const proxyEnabled = trimLogo || candidate.provider === "bgg" || imageSettings.some(
        (setting) => setting.providerCode === candidate.provider && setting.proxyImagesEnabled,
      );
      return {
        ...candidate,
        imageUrl: proxyEnabled
          ? getProviderImageRelayUrl(candidate.provider, previewImageUrl, trimLogo)
          : previewImageUrl,
        token: createCoverCandidateToken(candidate),
      };
    }),
  });
}
