import type { MediaType } from "@/lib/media/types";

export type MediaProviderCode =
  | "fanart-tv"
  | "musicbrainz"
  | "mangaupdates"
  | "bgg"
  | "tmdb"
  | "comic-vine"
  | "open-library"
  | "google-books"
  | "igdb"
  | "rawg"
  | "jikan"
  | "anilist"
  | "fantlab"
  | "roblox";

export type CoverProviderCode = MediaProviderCode;

export const COVER_PROVIDER_CODES = [
  "fanart-tv",
  "musicbrainz",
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
] as const satisfies readonly MediaProviderCode[];

export function isCoverProviderCode(value: string): value is CoverProviderCode {
  return COVER_PROVIDER_CODES.some((providerCode) => providerCode === value);
}

export type CoverAttribution = {
  copyright?: string;
  sourceLink?: string;
  author: string;
  licenseName: string;
  licenseUrl: string;
  sourceUrl: string;
  originalUrl: string;
  changes: string;
};

export type CoverImageType = "cover" | "logo" | "photo";

export type CoverCandidate = {
  imageType?: CoverImageType;
  thumbnailUrl?: string;
  attribution?: CoverAttribution;
  id: string;
  provider: CoverProviderCode;
  title: string;
  imageUrl: string;
  sourcePageUrl: string | null;
  width?: number;
  height?: number;
  year?: number;
  confidence?: number;
};

export type SignedCoverCandidate = CoverCandidate & {
  token: string;
};

export type CoverSearchInput = {
  title: string;
  originalTitle: string | null;
  mediaType: MediaType;
  releaseYear: number | null;
  titleSource?: Pick<TitleMetadataInput, "provider" | "externalId"> | null;
};

export type TitleSearchInput = {
  musicSearchMode?: "work";
  query: string;
  mediaType: MediaType;
};

export type TitleMetadataInput = {
  provider: MediaProviderCode;
  externalId: string;
  mediaType: MediaType;
  /** Missing-only jobs may reuse saved evidence; periodic refreshes fetch a new response. */
  reuseSavedSnapshot?: boolean;
};

export type MediaTitleCandidate = {
  id: string;
  provider: MediaProviderCode;
  externalId: string;
  mediaType: MediaType;
  title: string;
  originalTitle: string | null;
  description: string | null;
  coverUrl: string | null;
  sourcePageUrl: string | null;
  releaseYear: number | null;
  platforms?: string[];
  confidence?: number;
  subtitle?: string | null;
};

export type SignedMediaTitleCandidate = MediaTitleCandidate & {
  titleSourceToken: string;
};

export type ProviderTitlePart = import("@/lib/media/title-parts").TitlePartProviderInput;

export type MediaTitleMetadata = {
  /** Server-only transient provider evidence for genre suggestions; never persisted or signed. */
  genreFacts?: Record<string, unknown>;
  platformFacts?: Record<string, unknown>;
  companyReferences?: import("@/lib/creators/game-companies").GameCompanyReference[];
  creatorReferences?: Pick<import("@/lib/media/creators").BggCreatorReference, "externalId" | "name" | "roleCode">[];
  snapshotReferences?: import("@/lib/providers/snapshot-values").SnapshotReference[];
  parts?: ProviderTitlePart[];
  provider: MediaProviderCode;
  externalId: string;
  sourceUrl: string | null;
  facts: Record<string, unknown>;
  /** Partial enrichment of the selected candidate. Empty/missing values do not clear form fields. */
  fields?: {
    aliases?: string[];
    title?: string | null;
    originalTitle?: string | null;
    description?: string | null;
    releaseYear?: number | null;
  };
};

export type ProviderSearchOptions = {
  providerRequestMode?: import("./provider-request-budget").ProviderRequestMode;
  providerRateLimits?: readonly import("@/db/queries/cover-settings").CoverProviderRateLimitValue[];
  /** Connection checks must reach the provider rather than use a cached response. */
  bypassCache?: boolean;
  candidateLimit: number;
  tmdbResultScanLimit: number;
  requestTimeoutMs?: number;
  providerCredentials?: Partial<Record<MediaProviderCode, Record<string, string>>>;
  beforeProviderSearch?: (
    providerCode: MediaProviderCode,
  ) => Promise<boolean | "provider-daily-limit" | "rate-limit-unavailable">;
};

export type CoverSearchOptions = ProviderSearchOptions;
export type TitleSearchOptions = ProviderSearchOptions;
export type TitleMetadataOptions = ProviderSearchOptions & {
  providerResponseMaxMib?: number;
  snapshotJobGuard?: {runId:number;lockToken:string};
  snapshotReuseAfter?: Date;
  signal?: AbortSignal;
  enrichTitleFields?: boolean;
};

export type ProviderConnectionError = "missing-credentials" | "invalid-credentials" | "timeout" | "unavailable";

export type MediaProvider = {
  code: MediaProviderCode;
  mediaTypes: readonly MediaType[];
  supportsTitleSource?(input: TitleMetadataInput): boolean;
  checkConnection?(credentials?: Record<string, string>): Promise<ProviderConnectionError | null>;
  searchCoverCandidates?(
    input: CoverSearchInput,
    options: CoverSearchOptions,
  ): Promise<CoverCandidate[]>;
  getCoverCandidatesByTitleSource?(
    input: CoverSearchInput,
    options: CoverSearchOptions,
  ): Promise<CoverCandidate[]>;
  searchTitleCandidates?(
    input: TitleSearchInput,
    options: TitleSearchOptions,
  ): Promise<MediaTitleCandidate[]>;
  getTitleMetadata?(
    input: TitleMetadataInput,
    options: TitleMetadataOptions,
  ): Promise<MediaTitleMetadata | null>;
};

export type CoverProvider = MediaProvider & {
  searchCoverCandidates(
    input: CoverSearchInput,
    options: CoverSearchOptions,
  ): Promise<CoverCandidate[]>;
};

export type CoverSourceInput = {
  imageType?: CoverImageType;
  attribution?: CoverAttribution | null;
  provider: CoverProviderCode | null;
  externalId: string | null;
  pageUrl: string | null;
};
