import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";

import { searchCoverCandidates, type CoverProviderRuntimeSetting } from "@/lib/covers/registry";
import type { CoverCandidate, CoverSearchInput, MediaProvider } from "@/lib/covers/types";

const input: CoverSearchInput = {
  title: "Selected record", originalTitle: null, releaseYear: null,
  mediaType: "anime", titleSource: { provider: "jikan", externalId: "123" },
};
const options = { candidateLimit: 3, tmdbResultScanLimit: 5, requestTimeoutMs: 1000 };
const candidate = (id: string, provider: CoverCandidate["provider"] = "anilist"): CoverCandidate => ({
  id, provider, title: "Selected record", imageUrl: `https://images.test/${id}.jpg`, sourcePageUrl: null,
});
const settings: CoverProviderRuntimeSetting[] = [
  { mediaType: "anime", providerCode: "anilist", priority: 1 },
  { mediaType: "anime", providerCode: "jikan", priority: 2 },
];
const supplemental = (overrides: Partial<MediaProvider> = {}): MediaProvider => ({
  code: "anilist", mediaTypes: ["anime"],
  supportsTitleSource: source => source.provider === "jikan" && source.externalId === "123",
  getCoverCandidatesByTitleSource: async selected => {
    assert.deepEqual(selected, input);
    return [candidate("extra")];
  },
  ...overrides,
});

test("compatible supplementary covers work without an enabled primary provider", async () => {
  for (const providers of [
    [supplemental()],
    [supplemental(), { code: "jikan", mediaTypes: ["anime"], getCoverCandidatesByTitleSource: async () => { throw new Error("disabled"); } } satisfies MediaProvider],
  ]) {
    const result = await searchCoverCandidates(input, providers, options, [
      ...settings, { mediaType: "anime", providerCode: "jikan", priority: 2, enabled: false },
    ]);
    assert.deepEqual(result.candidates, [candidate("extra")]);
    assert.equal(result.error, null);
  }
});

test("selected-source requests run in parallel and merge by priority before deduplication and limiting", async () => {
  let primaryStarted = false;
  let releasePrimary!: () => void;
  const started = new Promise<void>(resolve => { releasePrimary = resolve; });
  const providers: MediaProvider[] = [
    { code: "jikan", mediaTypes: ["anime"], getCoverCandidatesByTitleSource: async () => {
      primaryStarted = true;
      releasePrimary();
      return [candidate("duplicate", "jikan"), candidate("primary", "jikan")];
    } },
    supplemental({ getCoverCandidatesByTitleSource: async () => {
      await started;
      assert.equal(primaryStarted, true);
      return [candidate("extra"), candidate("duplicate"), candidate("third")];
    } }),
  ];
  const result = await searchCoverCandidates(input, providers, options, settings);
  assert.deepEqual(result.candidates.map(value => value.id), ["extra", "duplicate", "third"]);
  assert.equal(result.candidates[1].provider, "anilist");
});

test("one provider failure does not hide supplemental results", async () => {
  const result = await searchCoverCandidates(input, [supplemental(), {
    code: "jikan", mediaTypes: ["anime"],
    getCoverCandidatesByTitleSource: async () => { throw new Error("offline"); },
  }], options, settings);
  assert.deepEqual(result.candidates, [candidate("extra")]);
  assert.equal(result.error, null);
});

test("supplemental source routing respects cover switches and quota guards", async () => {
  const disabled = await searchCoverCandidates(input, [supplemental()], options, [
    { mediaType: "anime", providerCode: "anilist", priority: 1, coverSearchEnabled: false },
  ]);
  assert.deepEqual(disabled.candidates, []);
  const blocked = await searchCoverCandidates(input, [supplemental()], {
    ...options, beforeProviderSearch: async () => false,
  }, settings);
  assert.equal(blocked.error, "provider-daily-limit");
  assert.deepEqual(blocked.candidates, []);
});

test("unmatched sources preserve legacy anime free-text fallback", async () => {
  let exactCalls = 0;
  const result = await searchCoverCandidates(input, [supplemental({
    supportsTitleSource: () => false,
    getCoverCandidatesByTitleSource: async () => { exactCalls++; return []; },
    searchCoverCandidates: async () => [candidate("legacy")],
  })], options, settings);
  assert.deepEqual(result.candidates, [candidate("legacy")]);
  assert.equal(exactCalls, 0);
});

test("selected film source can use a supplement without its primary or free-text search", async () => {
  const filmInput: CoverSearchInput = { ...input, mediaType: "film", titleSource: { provider: "tmdb", externalId: "42" } };
  let calls = 0;
  const provider: MediaProvider = {
    code: "anilist", mediaTypes: ["film"],
    supportsTitleSource: source => {
      assert.deepEqual(source, { mediaType: "film", provider: "tmdb", externalId: "42" });
      return true;
    },
    getCoverCandidatesByTitleSource: async selected => {
      calls++;
      assert.deepEqual(selected, filmInput);
      return [candidate("film")];
    },
    searchCoverCandidates: async () => { throw new Error("free-text search must not run"); },
  };
  const result = await searchCoverCandidates(filmInput, [provider], options, []);
  assert.equal(calls, 1);
  assert.deepEqual(result.candidates, [candidate("film")]);
  const unmatched = await searchCoverCandidates(filmInput, [{ ...provider, supportsTitleSource: undefined }], options, []);
  assert.deepEqual(unmatched.candidates, []);
  assert.equal(calls, 1);
});
