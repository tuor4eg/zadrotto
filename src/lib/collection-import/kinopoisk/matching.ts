import "server-only";

import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { getCoverProviderCredentialsForSearch, getCoverProviderRateLimits, getCoverSettings } from "@/db/queries/cover-settings";
import { findPublishedMediaItemDuplicateCandidatesBatch } from "@/db/queries/media-items";
import { reviewArchiveDuplicates } from "./archive-duplicates";
import { mediaItemMetadata, mediaItems } from "@/db/schema";
import { ProviderHttpError, withProviderTimeout } from "@/lib/covers/providers/shared";
import { createTmdbCandidateLookup } from "@/lib/covers/providers/tmdb";
import { fetchProviderRequest, ProviderRequestDeferredError } from "@/lib/covers/provider-request-budget";
import { boundedJson } from "@/lib/providers/book-fetch";
import { normalizeSearchText } from "@/lib/search/normalize";
import { matchExternalIds } from "@/lib/wikidata/matching";
import type { ImportedCollectionEntry } from "../types";
import { resolveKinopoiskEntries, tmdbKey, type Candidate, type Existing, type TmdbLookupCheckpoint, type TmdbReference, type WorkType } from "./resolve";

export function existingTmdbEntriesQuery(refs: TmdbReference[]) {
  const conditions = (["film", "series"] as const).flatMap((mediaType) => {
    const ids = refs.filter((ref) => ref.mediaType === mediaType).map(({ externalId }) => externalId);
    return ids.length ? [and(eq(mediaItems.mediaType, mediaType), inArray(mediaItemMetadata.sourceExternalId, ids))] : [];
  });
  return db.select({
    mediaItemId: mediaItems.id, mediaType: mediaItems.mediaType,
    externalId: mediaItemMetadata.sourceExternalId,
    title: mediaItems.title, originalTitle: mediaItems.originalTitle, releaseYear: mediaItems.releaseYear,
  }).from(mediaItemMetadata).innerJoin(mediaItems, eq(mediaItems.id, mediaItemMetadata.mediaItemId))
    .where(and(eq(mediaItemMetadata.sourceProvider, "tmdb"), conditions.length ? or(...conditions) : sql`false`));
}

async function loadExisting(refs: TmdbReference[]): Promise<Existing[]> {
  if (!refs.length) return [];
  const rows = await existingTmdbEntriesQuery(refs);
  return rows.flatMap((row) => row.externalId && (row.mediaType === "film" || row.mediaType === "series")
    ? [{ ...row, externalId: row.externalId, mediaType: row.mediaType }] : []);
}

function memoizeRequest<Args extends unknown[], Result>(formatKey: (...args: Args) => string, request: (...args: Args) => Promise<Result>) {
  const requests = new Map<string, Promise<Result>>();
  return (...args: Args) => {
    const key = formatKey(...args);
    let response = requests.get(key);
    if (!response) {
      response = request(...args);
      requests.set(key, response);
    }
    return response;
  };
}

function checkpointResult<Args extends unknown[], Result>(
  completed: Record<string, Result>,
  formatKey: (...args: Args) => string,
  request: (...args: Args) => Promise<Result>,
) {
  return async (...args: Args) => {
    const key = formatKey(...args);
    if (Object.hasOwn(completed, key)) return completed[key];
    const result = await request(...args);
    completed[key] = result;
    return result;
  };
}

export async function matchKinopoiskCollection(
  entries: readonly ImportedCollectionEntry[],
  signal?: AbortSignal,
  maxRequestTimeoutMs = Number.POSITIVE_INFINITY,
  savedCheckpoints: readonly (TmdbLookupCheckpoint | null)[] = [],
) {
  const startedAt = performance.now();
  let requests = 0;
  const deferred = new Map<number, ProviderRequestDeferredError>();
  const checkpoints = entries.map((_, index) => {
    const saved = savedCheckpoints[index];
    return { byId: { ...saved?.byId }, byImdb: { ...saved?.byImdb }, byTitle: { ...saved?.byTitle } };
  });
  let provider: ReturnType<typeof loadProvider> | undefined;
  const getProvider = () => provider ??= loadProvider();
  async function loadProvider() {
    const [credentials, limits, settings] = await Promise.all([
      getCoverProviderCredentialsForSearch(), getCoverProviderRateLimits(), getCoverSettings(),
    ]);
    const token = credentials.tmdb?.accessToken?.trim();
    if (!token) throw new Error("provider-disabled");
    return createTmdbCandidateLookup(token, async <T>(url: URL, init?: RequestInit): Promise<T> => {
      signal?.throwIfAborted();
      const response = await fetchProviderRequest("tmdb", url, {
        ...init, headers: { accept: "application/json", ...init?.headers },
        redirect: "error", signal: withProviderTimeout(Math.min(settings.providerRequestTimeoutMs, maxRequestTimeoutMs), signal ?? init?.signal),
      }, { mode: "background", limits, beforeRequest: async () => { requests++; } });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ProviderHttpError(response.status, null);
      }
      return await boundedJson(response, settings.providerResponseMaxMib) as T;
    });
  }

  const titleKey = (mediaType: WorkType, title: string, year: number) => JSON.stringify([mediaType, title, year]);
  const imdbKey = (id: string) => id;
  const byId = memoizeRequest(tmdbKey, async ({ mediaType, externalId }: TmdbReference) => {
    try { return await (await getProvider()).byId(mediaType, externalId); }
    catch (error) {
      if (error instanceof ProviderHttpError && [404, 410].includes(error.status)) return null;
      throw error;
    }
  });
  const byImdb = memoizeRequest(imdbKey, async (id) => {
    try { return await (await getProvider()).byImdb(id); }
    catch (error) {
      if (error instanceof ProviderHttpError && [404, 410].includes(error.status)) return [];
      throw error;
    }
  });
  const byTitle = memoizeRequest(titleKey, async (mediaType, title, year) => {
    try { return await (await getProvider()).byTitle(mediaType, title, year); }
    catch (error) {
      if (error instanceof ProviderHttpError && [404, 410].includes(error.status)) return { candidates: [], incomplete: false };
      throw error;
    }
  });
  const results = await resolveKinopoiskEntries(entries, {
    isDeferred: (cause) => cause instanceof ProviderRequestDeferredError,
    onDeferred(index, cause) {
      if (!(cause instanceof ProviderRequestDeferredError)) return false;
      deferred.set(index, cause);
      return true;
    },
    forEntry(index) {
      const checkpoint = checkpoints[index];
      const searchTitle = checkpointResult(checkpoint.byTitle, titleKey, byTitle);
      return {
        byId: checkpointResult(checkpoint.byId, tmdbKey, byId),
        byImdb: checkpointResult(checkpoint.byImdb, imdbKey, byImdb),
        byTitle: (entry, releaseYear) => findTitleCandidates(entry, releaseYear, searchTitle),
      };
    },
    byId,
    byImdb,
    byTitle: (entry, releaseYear) => findTitleCandidates(entry, releaseYear, byTitle),
    wikidata: (ids) => matchExternalIds(ids.map((externalId) => ({ namespace: "kinopoisk", externalId })), ["tmdb:movie", "tmdb:tv", "imdb"]),
    local: loadExisting,
    archive: async (entries) => {
      const matches = await findPublishedMediaItemDuplicateCandidatesBatch(entries.map((entry) => ({
        title: entry.title, originalTitle: entry.originalTitle ?? null,
      })));
      return matches.map((candidates, index) => {
        const entry = entries[index];
        return candidates.filter(({ mediaType, releaseYear }) =>
          (mediaType === "film" || mediaType === "series")
          && (!entry.mediaType || entry.mediaType === mediaType)
          && (entry.releaseYear == null || releaseYear == null || Math.abs(entry.releaseYear - releaseYear) <= 1),
        ).map(({ id, title, originalTitle, releaseYear, mediaType }) => ({
          mediaItemId: id, title, originalTitle, releaseYear, mediaType, externalId: null,
        }));
      });
    },
    candidateFromReference: (entry, ref) => /^[1-9]\d*$/.test(ref.externalId)
      && Number.isSafeInteger(Number(ref.externalId)) && (!entry.mediaType || entry.mediaType === ref.mediaType)
      ? { ...ref, title: entry.title, originalTitle: entry.originalTitle ?? null, releaseYear: entry.releaseYear ?? null }
      : null,
  }, signal);
  signal?.throwIfAborted();
  const reviewed = await reviewArchiveDuplicates(entries, results, findPublishedMediaItemDuplicateCandidatesBatch);
  return { results: reviewed, checkpoints, deferred, requests, durationMs: Math.round(performance.now() - startedAt) };
}

async function findTitleCandidates(
  entry: ImportedCollectionEntry,
  releaseYear: number,
  searchTitle: (mediaType: WorkType, title: string, year: number) => Promise<{ candidates: Candidate[]; incomplete: boolean }>,
) {
  const candidates = [];
  let incomplete = false;
  const titles = [...new Map([entry.title, entry.originalTitle].filter((title): title is string => Boolean(title))
    .map((title) => [normalizeSearchText(title), title])).values()];
  const types = entry.mediaType === "film" || entry.mediaType === "series"
    ? [entry.mediaType] as const : ["film", "series"] as const;
  for (const title of titles) {
    for (const mediaType of types) {
      const result = await searchTitle(mediaType, title, releaseYear);
      candidates.push(...result.candidates.filter((candidate) =>
        candidate.releaseYear === releaseYear && [candidate.title, candidate.originalTitle].some((name) =>
          name && titles.some((input) => normalizeSearchText(input) === normalizeSearchText(name)))));
      incomplete ||= result.incomplete;
    }
    if (candidates.length || incomplete) break;
  }
  return { candidates, incomplete };
}
