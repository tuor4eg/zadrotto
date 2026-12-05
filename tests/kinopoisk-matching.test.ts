import assert from "node:assert/strict";
import test from "node:test";

import { resolveKinopoiskEntries, type Candidate, type ResolverDependencies } from "../src/lib/collection-import/kinopoisk/resolve";
import { createTmdbCandidateLookup } from "../src/lib/covers/providers/tmdb";
import type { ExternalIdMatch, ExternalIdentifier } from "../src/lib/wikidata/matching";

const entry = { externalId: "123", title: "Зимний лес", originalTitle: "Winter Forest", releaseYear: 2020 };
const film: Candidate = { externalId: "44", mediaType: "film", title: entry.title, originalTitle: null, releaseYear: 2020 };
const series: Candidate = { ...film, mediaType: "series" };
const movie = { namespace: "tmdb:movie", externalId: "44" };
const tv = { namespace: "tmdb:tv", externalId: "44" };
const imdb = { namespace: "imdb", externalId: "tt0055" };

function match(identifiers: ExternalIdentifier[], status: ExternalIdMatch["status"] = "unique"): ExternalIdMatch {
  return { source: { namespace: "kinopoisk", externalId: entry.externalId }, status, candidates: [{ wikidataId: "Q1", identifiers }] };
}

function dependencies(overrides: Partial<ResolverDependencies>): ResolverDependencies {
  const unexpected = async () => assert.fail("Unexpected lookup");
  return {
    wikidata: async (ids) => ids.map(() => match([], "missing")),
    local: unexpected, byId: unexpected, byImdb: unexpected, byTitle: unexpected,
    ...overrides,
  };
}

test("batches Wikidata and local reads, preserving separate movie and TV ID spaces", async () => {
  const results = await resolveKinopoiskEntries([entry, { ...entry, externalId: "124", mediaType: "series" }], dependencies({
    wikidata: async (ids) => {
      assert.deepEqual(ids, ["123", "124"]);
      return [match([movie]), match([tv])];
    },
    local: async (refs) => {
      assert.deepEqual(refs.map(({ mediaType, externalId }) => [mediaType, externalId]), [["film", "44"], ["series", "44"]]);
      return [{ ...film, mediaItemId: 7 }];
    },
    byId: async (ref) => {
      assert.deepEqual(ref, { mediaType: "series", externalId: "44" });
      return series;
    },
  }));
  assert.deepEqual(results, [
    { status: "existing", method: "tmdb_id", candidate: { ...film, mediaItemId: 7 } },
    { status: "external", method: "tmdb_id", candidate: series },
  ]);
});

test("offers an archive candidate before IMDb or title search", async () => {
  const localCandidate = { ...film, externalId: null, mediaItemId: 7 };
  const [result] = await resolveKinopoiskEntries([entry], dependencies({
    wikidata: async () => [match([imdb])],
    archive: async (entries) => {
      assert.deepEqual(entries, [entry]);
      return [[localCandidate]];
    },
  }));
  assert.deepEqual(result, { status: "archive_review", candidates: [localCandidate] });
});

test("can defer fetching a unique TMDB reference until confirmation", async () => {
  const [result] = await resolveKinopoiskEntries([entry], dependencies({
    wikidata: async () => [match([movie])],
    local: async () => [],
    candidateFromReference: () => film,
  }));
  assert.deepEqual(result, { status: "external", method: "tmdb_id", candidate: film });
});

test("uses IMDb after a missing direct TMDB result, and batch-checks the fallback locally", async () => {
  const existing = { ...series, mediaItemId: 7 };
  let localCalls = 0;
  const [result] = await resolveKinopoiskEntries([entry], dependencies({
    wikidata: async () => [match([movie, imdb])],
    local: async () => ++localCalls === 1 ? [] : [existing],
    byId: async () => null,
    byImdb: async (id) => {
      assert.equal(id, "tt0055");
      return [series];
    },
  }));
  assert.deepEqual(result, { status: "existing", method: "imdb_id", candidate: existing });
  assert.equal(localCalls, 2);
});

test("title and year fallback keeps multiple candidates, and distinguishes missing and incomplete", async () => {
  for (const [result, status] of [
    [{ candidates: [film, series], incomplete: false }, "ambiguous"],
    [{ candidates: [{ ...film, releaseYear: 2021 }], incomplete: false }, "missing"],
    [{ candidates: [film], incomplete: true }, "ambiguous"],
    [{ candidates: [film, film], incomplete: false }, "external"],
  ] as const) {
    const [resolved] = await resolveKinopoiskEntries([entry], dependencies({
      wikidata: async () => [match([imdb])], byImdb: async () => [],
      byTitle: async (_entry, year) => {
        assert.equal(year, 2020);
        return { ...result, candidates: [...result.candidates] };
      },
      local: async () => [],
    }));
    assert.equal(resolved.status, status);
  }
});

test("does not resolve Wikidata conflicts, contradictory metadata or duplicate local records", async () => {
  const [conflict] = await resolveKinopoiskEntries([entry], dependencies({
    wikidata: async () => [match([movie, tv])], local: async () => [{ ...film, mediaItemId: 1 }], byId: async () => series,
  }));
  assert.equal(conflict.status === "ambiguous" && conflict.reason, "wikidata_conflict");
  assert.equal(conflict.status === "ambiguous" && conflict.candidates.length, 2);

  for (const [rows, reason] of [
    [[{ ...film, title: "Другое произведение", mediaItemId: 1 }], "metadata_conflict"],
    [[{ ...film, mediaItemId: 1 }, { ...film, mediaItemId: 2 }], "multiple_local"],
  ] as const) {
    const [result] = await resolveKinopoiskEntries([entry], dependencies({
      wikidata: async () => [match([movie])], local: async () => [...rows],
    }));
    assert.equal(result.status === "ambiguous" && result.reason, reason);
  }

  for (const candidate of [{ ...film, releaseYear: 2000 }, series]) {
    const [result] = await resolveKinopoiskEntries([{ ...entry, mediaType: "film" }], dependencies({
      wikidata: async () => [match([movie])], local: async () => [], byId: async () => candidate,
    }));
    assert.equal(result.status === "ambiguous" && result.reason, "metadata_conflict");
  }
});

test("keeps ready rows and propagates provider deferral from ordinary and conflicting lookups", async () => {
  const wait = new Error("provider waits");
  const ready = { ...entry, externalId: "777", releaseYear: undefined };
  const conflict = { ...entry, externalId: "888" };
  const deferred: number[] = [];
  let titles = 0;
  const results = await resolveKinopoiskEntries([entry, ready, conflict], dependencies({
    wikidata: async () => [match([imdb]), match([]), match([movie, tv])],
    local: async () => [],
    byImdb: async () => { throw wait; },
    byId: async () => { throw wait; },
    byTitle: async () => { titles++; return { candidates: [], incomplete: false }; },
    isDeferred: (cause) => cause === wait,
    onDeferred(index, cause) {
      assert.equal(cause, wait);
      deferred.push(index);
      return true;
    },
  }));
  assert.deepEqual(deferred.sort(), [0, 2]);
  assert.equal(results[1].status, "missing");
  assert.equal(titles, 0);
});

test("limits concurrent external lookups and reports a remote failure instead of falling back", async () => {
  let active = 0;
  let peak = 0;
  const items = Array.from({ length: 10 }, (_, i) => ({ ...entry, externalId: String(i) }));
  const results = await resolveKinopoiskEntries(items, dependencies({
    wikidata: async () => items.map(() => match([movie, imdb])),
    local: async () => [],
    byId: async () => {
      peak = Math.max(peak, ++active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      active--;
      throw Object.assign(new Error("provider unavailable"), { status: 503 });
    },
  }));
  assert.equal(peak, 3);
  assert.ok(results.every((result) => result.status === "error" && result.stage === "tmdb_id" && result.code === "http-503"));
});

test("TMDB candidate lookup uses the typed details, IMDb and year-filtered search endpoints", async () => {
  const urls: URL[] = [];
  const movieResult = { id: 44, title: entry.title, release_date: "2020-03-01" };
  const seriesResult = { id: 44, name: entry.title, first_air_date: "2020-03-01" };
  const lookup = createTmdbCandidateLookup("test-token", async <T>(url: URL) => {
    urls.push(url);
    const result = url.pathname.includes("/find/") ? { movie_results: [movieResult], tv_results: [seriesResult] }
      : url.pathname.includes("/search/") ? { results: [seriesResult], total_pages: 2 } : movieResult;
    return result as T;
  });
  assert.deepEqual(await lookup.byId("film", "44"), film);
  assert.deepEqual(await lookup.byImdb("tt0055"), [film, series]);
  assert.deepEqual(await lookup.byTitle("series", entry.title, 2020), { candidates: [series], incomplete: true });
  assert.deepEqual(urls.map(({ pathname }) => pathname), ["/3/movie/44", "/3/find/tt0055", "/3/search/tv"]);
  assert.equal(urls[1].searchParams.get("external_source"), "imdb_id");
  assert.equal(urls[2].searchParams.get("first_air_date_year"), "2020");
});
