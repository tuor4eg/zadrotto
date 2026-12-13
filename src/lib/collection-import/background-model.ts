import type { Resolution, Candidate, ArchiveCandidate } from "./kinopoisk/resolve";
import type { ImportedCollectionEntry } from "./types";

export const COLLECTION_IMPORT_JOB = "collection-import.kinopoisk";
export const COLLECTION_LIMIT = 10_000;
export const COLLECTION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const COLLECTION_PAGE_SIZE = 50;
export const RESULT_CATEGORIES = ["existing_by_id", "new_by_id", "title_year_review", "ambiguous", "missing", "technical_error"] as const;
export type ResultCategory = (typeof RESULT_CATEGORIES)[number];
export type PublicCandidate = (Candidate & { mediaItemId?: number }) | ArchiveCandidate;
export type Preview = { category: ResultCategory; preselected: boolean; candidates: PublicCandidate[]; archiveDuplicate?: boolean; errorCode?: "provider-unavailable" };

export function publicEntry(entry: ImportedCollectionEntry): ImportedCollectionEntry {
  return {
    externalId: entry.externalId, title: entry.title, originalTitle: entry.originalTitle,
    releaseYear: entry.releaseYear, mediaType: entry.mediaType, ratedAt: entry.ratedAt,
    rating: entry.rating && { value: entry.rating.value, min: entry.rating.min, max: entry.rating.max },
  };
}

function publicCandidate(candidate: PublicCandidate): PublicCandidate {
  if (candidate.externalId === null) return {
    externalId: null, title: candidate.title, originalTitle: candidate.originalTitle,
    releaseYear: candidate.releaseYear, mediaType: candidate.mediaType, mediaItemId: candidate.mediaItemId,
  };
  return {
    externalId: candidate.externalId, title: candidate.title, originalTitle: candidate.originalTitle,
    releaseYear: candidate.releaseYear, mediaType: candidate.mediaType, mediaItemId: candidate.mediaItemId,
  };
}

export function previewForResolution(result: Resolution): Preview {
  switch (result.status) {
    case "existing":
    case "external": {
      const byId = result.method !== "title_year";
      const category = byId ? result.status === "existing" ? "existing_by_id" : "new_by_id" : "title_year_review";
      return { category, preselected: byId, candidates: [publicCandidate(result.candidate)] };
    }
    case "archive_review":
      return { category: "title_year_review", preselected: false, archiveDuplicate: true, candidates: result.candidates.map(publicCandidate) };
    case "ambiguous":
      return { category: "ambiguous", preselected: false, candidates: result.candidates.map(publicCandidate) };
    case "missing":
      return { category: "missing", preselected: false, candidates: [] };
    case "error":
      return { category: "technical_error", preselected: false, candidates: [], errorCode: "provider-unavailable" };
  }
}

export function publicPreview(preview: Preview): Preview {
  return {
    category: preview.category, preselected: preview.preselected, candidates: preview.candidates.map(publicCandidate),
    archiveDuplicate: preview.archiveDuplicate === true ? true : undefined,
    errorCode: preview.category === "technical_error" ? "provider-unavailable" : undefined,
  };
}

const PUBLIC_JOB_ERRORS = new Set([
  "collection-too-large", "private_profile", "captcha", "authorization_required", "incomplete_collection",
  "unexpected_structure", "network_error", "response_limit", "timeout",
]);

export function publicJobError(code: string | null) {
  return code && PUBLIC_JOB_ERRORS.has(code) ? code : "import-failed";
}

export function publicProviderWaitReason(code: string | null) {
  switch (code) {
    case "provider-rate-limit":
    case "provider-daily-limit":
    case "rate-limit-unavailable":
    case "provider-interactive-priority":
    case "provider-background-paused":
      return code;
    default:
      return null;
  }
}
