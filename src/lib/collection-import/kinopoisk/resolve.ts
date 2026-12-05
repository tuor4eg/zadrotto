import { normalizeSearchText } from "@/lib/search/normalize";
import type { ExternalIdMatch } from "@/lib/wikidata/matching";
import type { ImportedCollectionEntry } from "../types";

export type WorkType = "film" | "series";
export type TmdbReference = { externalId: string; mediaType: WorkType };
export type Candidate = TmdbReference & { title: string; originalTitle: string | null; releaseYear: number | null };
export type TmdbLookupCheckpoint = {
  byId?: Record<string, Candidate | null>;
  byImdb?: Record<string, Candidate[]>;
  byTitle?: Record<string, { candidates: Candidate[]; incomplete: boolean }>;
};
export type Existing = Candidate & { mediaItemId: number };
export type ArchiveCandidate = Omit<Candidate, "externalId" | "mediaType"> & { mediaItemId: number; externalId: null; mediaType: string };
type Method = "tmdb_id" | "imdb_id" | "title_year";

export type Resolution =
  | { status: "existing"; method: Method; candidate: Existing }
  | { status: "external"; method: Method; candidate: Candidate }
  | { status: "ambiguous"; method: Method; reason: string; candidates: Candidate[]; wikidata?: ExternalIdMatch }
  | { status: "archive_review"; candidates: ArchiveCandidate[] }
  | { status: "missing" }
  | { status: "error"; stage: "wikidata" | "local" | Method; code: string };

export type ResolverDependencies = {
  forEntry?: (index: number) => Pick<ResolverDependencies, "byId" | "byImdb" | "byTitle">;
  onDeferred?: (index: number, cause: unknown) => boolean;
  isDeferred?: (cause: unknown) => boolean;
  wikidata: (ids: string[]) => Promise<ExternalIdMatch[]>;
  local: (ids: TmdbReference[]) => Promise<Existing[]>;
  archive?: (entries: readonly ImportedCollectionEntry[]) => Promise<ArchiveCandidate[][]>;
  candidateFromReference?: (entry: ImportedCollectionEntry, ref: TmdbReference) => Candidate | null;
  byId: (ref: TmdbReference) => Promise<Candidate | null>;
  byImdb: (id: string) => Promise<Candidate[]>;
  byTitle: (entry: ImportedCollectionEntry, releaseYear: number) => Promise<{ candidates: Candidate[]; incomplete: boolean }>;
};

export const tmdbKey = (ref: TmdbReference) => `${ref.mediaType}:${ref.externalId}`;

function typeCompatible(entry: ImportedCollectionEntry, candidate: Candidate) {
  return !entry.mediaType || entry.mediaType === candidate.mediaType;
}

function titleMatches(entry: ImportedCollectionEntry, candidate: Candidate) {
  const names = [entry.title, entry.originalTitle].map((name) => normalizeSearchText(name ?? "")).filter(Boolean);
  return [candidate.title, candidate.originalTitle].some((name) => names.includes(normalizeSearchText(name ?? "")));
}

function contradicts(entry: ImportedCollectionEntry, candidate: Candidate) {
  return !typeCompatible(entry, candidate) || !titleMatches(entry, candidate)
    || (entry.releaseYear != null && candidate.releaseYear != null && Math.abs(entry.releaseYear - candidate.releaseYear) > 1);
}

function tmdbReference(namespace: string, externalId: string): TmdbReference[] {
  return namespace === "tmdb:movie" ? [{ externalId, mediaType: "film" }]
    : namespace === "tmdb:tv" ? [{ externalId, mediaType: "series" }] : [];
}

function ambiguous(method: Method, reason: string, candidates: Candidate[] = [], wikidata?: ExternalIdMatch): Resolution {
  return { status: "ambiguous", method, reason, candidates, ...(wikidata && { wikidata }) };
}

function error(stage: Extract<Resolution, { status: "error" }>["stage"], cause: unknown): Resolution {
  const status = cause && typeof cause === "object" && "status" in cause && typeof cause.status === "number" ? cause.status : null;
  const message = cause instanceof Error ? cause.message : "";
  const code = status ? `http-${status}` : /^(provider-disabled|provider-daily-limit|rate-limit-unavailable|invalid-tmdb-response|invalid-tmdb-id)$/.test(message)
    ? message : cause instanceof Error && cause.name === "TimeoutError" ? "timeout" : "request-failed";
  return { status: "error", stage, code };
}

type Pending = { status: "pending"; method: Method; candidate: Candidate };
const CONCURRENCY = 3;

export async function resolveKinopoiskEntries(entries: readonly ImportedCollectionEntry[], deps: ResolverDependencies, signal?: AbortSignal): Promise<Resolution[]> {
  if (!entries.length) return [];
  let matches: ExternalIdMatch[];
  try { matches = await deps.wikidata(entries.map(({ externalId }) => externalId)); }
  catch (cause) { return entries.map(() => error("wikidata", cause)); }

  const references = matches.map((match) => match.candidates.flatMap(({ identifiers }) =>
    identifiers.flatMap(({ namespace, externalId }) => tmdbReference(namespace, externalId))));
  const initialRefs = references.flatMap((refs) => refs.slice(0, 5));
  let local: Map<string, Existing[]>;
  let archive: ArchiveCandidate[][] | undefined;
  try {
    local = await loadLocal(initialRefs, deps);
    if (deps.archive) {
      const unresolved = entries.flatMap((entry, index) =>
        references[index].length === 1 && local.has(tmdbKey(references[index][0])) ? [] : [{ entry, index }]);
      const matches = unresolved.length ? await deps.archive(unresolved.map(({ entry }) => entry)) : [];
      archive = entries.map(() => []);
      for (const [offset, { index }] of unresolved.entries()) archive[index] = matches[offset];
    }
  }
  catch (cause) { return entries.map(() => error("local", cause)); }

  const results: (Resolution | Pending)[] = new Array(entries.length);
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(entries.length, CONCURRENCY) }, async () => {
    while (!signal?.aborted && index < entries.length) {
      const i = index++;
      try {
        const lookups = deps.forEntry?.(i);
        results[i] = await resolveEntry(entries[i], matches[i], references[i], local, lookups ? { ...deps, ...lookups } : deps, archive?.[i]);
      } catch (cause) {
        if (!deps.onDeferred?.(i, cause)) throw cause;
        results[i] = { status: "error", stage: "tmdb_id", code: "deferred" };
      }
    }
  }));

  signal?.throwIfAborted();
  const fallbackRefs = results.flatMap((result) => {
    if (!("method" in result) || result.method === "tmdb_id") return [];
    if (result.status === "pending") return [result.candidate];
    return result.status === "ambiguous" ? result.candidates : [];
  });
  let fallback: Map<string, Existing[]>;
  try { fallback = await loadLocal(fallbackRefs, deps); }
  catch (cause) { return results.map((result, i) => result.status === "pending" && result.method !== "tmdb_id" ? error("local", cause) : finalize(result, undefined, entries[i])); }

  return results.map((result, i) => finalize(result, fallback, entries[i]));
}

async function loadLocal(refs: TmdbReference[], deps: ResolverDependencies) {
  const map = new Map<string, Existing[]>();
  if (!refs.length) return map;
  const unique = [...new Map(refs.map((ref) => [tmdbKey(ref), ref])).values()];
  for (const candidate of await deps.local(unique)) {
    const key = tmdbKey(candidate);
    const group = map.get(key) ?? [];
    group.push(candidate);
    map.set(key, group);
  }
  return map;
}

function resolveLocal(entry: ImportedCollectionEntry, method: Method, candidates: Existing[]): Resolution | undefined {
  if (candidates.length > 1) return ambiguous(method, "multiple_local", candidates);
  const candidate = candidates[0];
  if (!candidate) return;
  return contradicts(entry, candidate) ? ambiguous(method, "metadata_conflict", candidates)
    : { status: "existing", method, candidate };
}

function finalize(result: Resolution | Pending, local: Map<string, Existing[]> | undefined, entry: ImportedCollectionEntry): Resolution {
  if (result.status === "ambiguous" && local && result.method !== "tmdb_id") {
    return { ...result, candidates: result.candidates.flatMap((candidate) => local.get(tmdbKey(candidate)) ?? [candidate]) };
  }
  if (result.status !== "pending") return result;
  const { candidate, method } = result;
  return (method !== "tmdb_id" ? resolveLocal(entry, method, local?.get(tmdbKey(candidate)) ?? []) : undefined)
    ?? { status: "external", method, candidate };
}

async function resolveEntry(entry: ImportedCollectionEntry, match: ExternalIdMatch, refs: TmdbReference[], local: Map<string, Existing[]>, deps: ResolverDependencies, archive?: ArchiveCandidate[]): Promise<Resolution | Pending> {
  const ignoreLookupFailure = <T>(fallback: T) => (cause: unknown) => {
    if (deps.isDeferred?.(cause)) throw cause;
    return fallback;
  };
  const imdb = match.candidates.flatMap(({ identifiers }) => identifiers.filter(
    (id) => id.namespace === "imdb" && /^tt[0-9]+$/.test(id.externalId),
  ));
  if (archive?.length) return { status: "archive_review", candidates: archive };
  if (match.status === "ambiguous" || match.candidates.length > 1 || refs.length > 1) {
    const candidates: Candidate[] = [];
    const uniqueRefs = [...new Map(refs.map((ref) => [tmdbKey(ref), ref])).values()].slice(0, 5);
    for (const ref of uniqueRefs) {
      const existing = local.get(tmdbKey(ref));
      if (existing?.length) candidates.push(...existing);
      else {
        const candidate = await deps.byId(ref).catch(ignoreLookupFailure(null));
        if (candidate) candidates.push(candidate);
      }
    }
    if (uniqueRefs.length === 0) {
      for (const id of [...new Set(imdb.map(({ externalId }) => externalId))].slice(0, 5)) {
        candidates.push(...await deps.byImdb(id).catch(ignoreLookupFailure([])));
      }
    }
    const unique = [...new Map(candidates.map((candidate) => [
      `${tmdbKey(candidate)}:${"mediaItemId" in candidate ? candidate.mediaItemId : ""}`, candidate,
    ])).values()];
    return ambiguous(refs.length ? "tmdb_id" : "imdb_id", "wikidata_conflict", unique, match);
  }
  let method: Method = "tmdb_id";
  try {
    if (refs.length === 1) {
      const existing = resolveLocal(entry, method, local.get(tmdbKey(refs[0])) ?? []);
      if (existing) return existing;
      const candidate = deps.candidateFromReference?.(entry, refs[0]) ?? await deps.byId(refs[0]);
      if (candidate) return pick(entry, method, [candidate]);
    }
    method = "imdb_id";
    if (imdb.length) {
      const candidates = await deps.byImdb(imdb[0].externalId);
      if (candidates.length) return pick(entry, method, candidates);
    }
    method = "title_year";
    if (entry.releaseYear == null) return { status: "missing" };
    const searched = await deps.byTitle(entry, entry.releaseYear);
    const candidates = searched.candidates.filter((candidate) => candidate.releaseYear === entry.releaseYear && titleMatches(entry, candidate));
    if (searched.incomplete) return ambiguous(method, "incomplete_search", candidates);
    return candidates.length ? pick(entry, method, candidates) : { status: "missing" };
  } catch (cause) {
    if (deps.isDeferred?.(cause)) throw cause;
    return error(method, cause);
  }
}

function pick(entry: ImportedCollectionEntry, method: Method, candidates: Candidate[]): Resolution | Pending {
  const unique = [...new Map(candidates.map((candidate) => [tmdbKey(candidate), candidate])).values()];
  if (unique.length > 1) return ambiguous(method, "multiple_tmdb", unique);
  const [candidate] = unique;
  return contradicts(entry, candidate) ? ambiguous(method, "metadata_conflict", unique)
    : { status: "pending", method, candidate };
}
