import type { MediaProviderCode } from "@/lib/covers/types";
import type { MediaType } from "@/lib/media/types";

export type MediaMetadataRefreshSource = {
  provider: MediaProviderCode;
  externalId: string;
  mediaType: MediaType;
};

export type MediaMetadataRefreshSourceInput = {
  mediaType: MediaType;
  titleSource?: {
    provider: string | null | undefined;
    externalId: string | null | undefined;
  } | null;
  metadata?: {
    sourceProvider: string | null;
    sourceExternalId: string | null;
  } | null;
};

const MEDIA_PROVIDER_CODES = [
  "mangaupdates",
  "bgg",
  "tmdb",
  "comic-vine",
  "open-library",
  "google-books",
  "igdb",
  "rawg",
  "jikan",
  "anilist",
  "fantlab",
  "roblox",
  "musicbrainz",
] as const satisfies readonly MediaProviderCode[];

function isMediaProviderCode(value: string | null | undefined): value is MediaProviderCode {
  return Boolean(value && MEDIA_PROVIDER_CODES.some((providerCode) => providerCode === value));
}

function getColonPartExternalId(value: string, prefix: string) {
  if (!value.startsWith(`${prefix}:`)) {
    return null;
  }

  return value.split(":")[1]?.trim() || null;
}

function getOpenLibraryExternalId(value: string) {
  if (value.startsWith("/")) {
    return value;
  }

  return getColonPartExternalId(value, "work");
}

function getTmdbExternalIdFromUrl(value: string | null | undefined) {
  return value?.match(/themoviedb\.org\/(?:movie|tv)\/(\d+)/i)?.[1] ?? null;
}

function getOpenLibraryExternalIdFromUrl(value: string | null | undefined) {
  return value?.match(/openlibrary\.org(\/works\/[^/?#]+)/i)?.[1] ?? null;
}

function getJikanExternalIdFromUrl(value: string | null | undefined) {
  return value?.match(/myanimelist\.net\/anime\/(\d+)/i)?.[1] ?? null;
}

function getComicVineExternalIdFromUrl(value: string | null | undefined) {
  return value?.match(/comicvine\.gamespot\.com\/[^/]+\/4050-(\d+)/i)?.[1] ?? null;
}

export function normalizeMetadataExternalId(
  provider: MediaProviderCode,
  externalId: string | null | undefined,
  pageUrl?: string | null,
) {
  const value = externalId?.trim() || "";

  if (provider === "musicbrainz") {
    const id = value || pageUrl?.match(/musicbrainz\.org\/artist\/([0-9a-f-]+)/i)?.[1] || "";
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : null;
  }

  if (provider === "mangaupdates") {
    const id = getColonPartExternalId(value, "series") ?? value;
    return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
  }

  if (provider === "bgg") {
    const id = /^\d+$/.test(value) ? Number(value) : NaN;
    return Number.isSafeInteger(id) && id > 0 ? String(id) : null;
  }

  if (provider === "tmdb") {
    return (
      getColonPartExternalId(value, "movie") ??
      getColonPartExternalId(value, "tv") ??
      (value && /^\d+$/.test(value) ? value : null) ??
      getTmdbExternalIdFromUrl(pageUrl)
    );
  }

  if (provider === "igdb" || provider === "rawg" || provider === "roblox") {
    return getColonPartExternalId(value, "game") ?? (value && /^\d+$/.test(value) ? value : null);
  }

  if (provider === "jikan" || provider === "anilist") {
    return (
      getColonPartExternalId(value, "anime") ??
      (value && /^\d+$/.test(value) ? value : null) ??
      (provider === "jikan" ? getJikanExternalIdFromUrl(pageUrl) : null)
    );
  }

  if (provider === "comic-vine") {
    return (
      getColonPartExternalId(value, "volume") ??
      (value && /^\d+$/.test(value) ? value : null) ??
      getComicVineExternalIdFromUrl(pageUrl)
    );
  }

  if (provider === "google-books") {
    return getColonPartExternalId(value, "volume") ?? (value || null);
  }

  if (provider === "fantlab") {
    return (
      getColonPartExternalId(value, "work") ??
      (value && /^\d+$/.test(value) ? value : null) ??
      value.match(/(?:^|fantlab\.ru\/)work(\d+)(?:[/?#]|$)/i)?.[1] ??
      pageUrl?.match(/fantlab\.ru\/work(\d+)/i)?.[1] ??
      null
    );
  }

  return getOpenLibraryExternalId(value) ?? getOpenLibraryExternalIdFromUrl(pageUrl);
}

export function getMediaMetadataRefreshSource({
  mediaType,
  titleSource,
  metadata,
}: MediaMetadataRefreshSourceInput): MediaMetadataRefreshSource | null {
  if (isMediaProviderCode(titleSource?.provider)) {
    const externalId = normalizeMetadataExternalId(
      titleSource.provider,
      titleSource.externalId,
    );

    if (externalId) {
      return { provider: titleSource.provider, externalId, mediaType };
    }
  }

  if (isMediaProviderCode(metadata?.sourceProvider)) {
    const externalId = normalizeMetadataExternalId(
      metadata.sourceProvider,
      metadata.sourceExternalId,
    );

    if (externalId) {
      return { provider: metadata.sourceProvider, externalId, mediaType };
    }
  }

  return null;
}
