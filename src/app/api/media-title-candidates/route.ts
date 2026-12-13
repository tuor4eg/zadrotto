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
import {
  checkAuthorCoverSearchRateLimit,
  createProviderCoverSearchRateLimiter,
} from "@/lib/covers/rate-limits";
import { getMetadataProviderForMediaType, searchTitleCandidates } from "@/lib/covers/registry";
import { createMediaTitleSourceToken } from "@/lib/media/metadata-candidates";
import { isMediaTypeCode } from "@/lib/media/types";
import { getProviderImageRelayUrl } from "@/lib/covers/provider-image-relay";

import { findMusicBrainzWorkOwner, getMusicBrainzWorkReleases } from "@/db/queries/musicbrainz-works";
import { getAuthorMediaItemForEdit } from "@/db/queries/media-items";
import { getMediaItemMetadata } from "@/db/queries/media-item-metadata";
import { getMusicBrainzAlbum, getMusicBrainzReleaseGroupRedirects, isOfficialMusicBrainzWorkRelease, suggestMusicBrainzWorkReleases } from "@/lib/providers/musicbrainz-sql";
import { getMusicBrainzWorkBaseTitle } from "@/lib/providers/musicbrainz-work-title";
import { getMusicBrainzWorkCover } from "@/lib/covers/musicbrainz-work-cover";
import { musicBrainzWorkReleaseOption } from "@/lib/providers/musicbrainz-work-option";
import { validateMusicBrainzId } from "@/lib/providers/musicbrainz-adapter";

type MediaTitleCandidatesRequestBody = {
  musicSearchMode?: unknown;
  workAnchor?: unknown;
  mediaItemId?: unknown;
  mediaType?: unknown;
  query?: unknown;
};

function normalizeOptionalString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  const consentDenial = (await getCurrentAdminUser()) ? null : await getPersonalDataConsentDenial();
  if (consentDenial) return consentDenial;
  const [adminUser, author] = await Promise.all([getCurrentAdminUser(), getCurrentAuthor()]);

  if (!adminUser && !author) {
    return NextResponse.json({ candidates: [] }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as MediaTitleCandidatesRequestBody;
  const query = normalizeOptionalString(body.query);
  const mediaType = normalizeOptionalString(body.mediaType);

  const workMode = mediaType === "music" && body.musicSearchMode === "work";
  const workAnchor = workMode ? normalizeOptionalString(body.workAnchor) : null;

  if ((!query && !workAnchor) || !mediaType || !isMediaTypeCode(mediaType)) {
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
  if (workAnchor) {
    if (!getMetadataProviderForMediaType("music", "musicbrainz", undefined, providerSettings)) {
      return NextResponse.json({ error: "provider-unavailable" }, { status: 503 });
    }
    const permission = await providerRateLimiter.canSearchProvider("musicbrainz");
    if (permission !== true) return NextResponse.json({ error: permission }, { status: permission === "provider-daily-limit" ? 429 : 503 });
    let mbid: string;
    try {
      mbid = validateMusicBrainzId(workAnchor);
    } catch {
      return NextResponse.json({ error: "invalid-music-work" }, { status: 400 });
    }
    try {
      const itemId = body.mediaItemId;
      if (itemId !== undefined && (typeof itemId !== "number" || !Number.isSafeInteger(itemId) || itemId < 1)) {
        return NextResponse.json({ error: "invalid-music-work" }, { status: 400 });
      }
      if (itemId && !adminUser && (!author || !await getAuthorMediaItemForEdit(author.id, itemId))) {
        return NextResponse.json({ error: "invalid-music-work" }, { status: 403 });
      }
      if (itemId) {
        const metadata = await getMediaItemMetadata(itemId);
        if (metadata?.facts.musicBrainzWork !== true || metadata.sourceExternalId !== mbid) {
          return NextResponse.json({ error: "invalid-music-work" }, { status: 409 });
        }
      }
      const [anchor, current] = await Promise.all([
        getMusicBrainzAlbum(mbid),
        itemId ? getMusicBrainzWorkReleases(itemId) : [],
      ]);
      if ((!anchor || !isOfficialMusicBrainzWorkRelease(anchor)) && !itemId) {
        return NextResponse.json({ error: "invalid-music-work" }, { status: 404 });
      }
      const owner = !itemId && anchor ? await findMusicBrainzWorkOwner([
        anchor.id, ...(await getMusicBrainzReleaseGroupRedirects([anchor.id])).map(row => row.old_id),
      ]) : null;
      if (owner) return NextResponse.json({
        error: owner.publicationStatus === "published" ? "music-work-conflict" : "music-work-pending",
        existingCode: owner.publicationStatus === "published" ? owner.code : undefined,
      }, { status: 409 });
      const alreadySeen = new Set(current.map(row => row.mbid));
      const suggestions = anchor ? await suggestMusicBrainzWorkReleases(anchor) : [];
      if (alreadySeen.size && suggestions.length) {
        const redirects = await getMusicBrainzReleaseGroupRedirects(suggestions.map(album => album.id));
        for (const redirect of redirects) {
          if (alreadySeen.has(redirect.old_id)) alreadySeen.add(redirect.canonical_id);
        }
      }
      return NextResponse.json({
        anchor: itemId ? mbid : anchor?.id,
        baseTitle: anchor ? getMusicBrainzWorkBaseTitle(anchor.name ?? "") : null,
        confirmed: itemId ? current.filter(row => !row.excluded).map(row => ({
          mbid: row.mbid, title: row.name ?? (row.mbid === mbid ? anchor?.name : null) ?? row.mbid,
          year: row.year, artists: "", disambiguation: null,
          cover: getMusicBrainzWorkCover(row.posterSourceUrl, row.name ?? "Обложка релиза"),
        })) : anchor ? [musicBrainzWorkReleaseOption(anchor, true)] : [],
        suggested: suggestions.filter(raw => raw.id !== anchor?.id && !alreadySeen.has(raw.id)).map(raw => musicBrainzWorkReleaseOption(raw, true)),
      });
    } catch {
      return NextResponse.json({ error: "provider-unavailable" }, { status: 503 });
    }
  }
  const result = await searchTitleCandidates(
    {
      mediaType,
      query: query ?? "",
      ...(workMode ? { musicSearchMode: "work" } : {}),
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
    candidates: result.candidates.map((candidate) => ({
      ...candidate,
      coverUrl: candidate.provider === "bgg" && !providerSettings.some((setting) => setting.providerCode === "bgg" && setting.mediaType === "boardgame" && setting.coverSearchEnabled)
        ? null : candidate.coverUrl && (candidate.provider === "bgg" || imageSettings.some(
        (setting) => setting.providerCode === candidate.provider && setting.proxyImagesEnabled,
      )) ? getProviderImageRelayUrl(candidate.provider, candidate.coverUrl) : candidate.coverUrl,
      titleSourceToken: workMode ? "" : createMediaTitleSourceToken({
        provider: candidate.provider,
        externalId: candidate.externalId,
        mediaType: candidate.mediaType,
        title: candidate.title,
        originalTitle: candidate.originalTitle,
        description: candidate.description,
        releaseYear: candidate.releaseYear,
        sourceUrl: candidate.sourcePageUrl,
      }),
    })),
  });
}
