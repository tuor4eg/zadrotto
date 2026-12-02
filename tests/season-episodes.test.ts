import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSeasonEpisodeDuration, getSeasonEpisodes, isSeasonEpisodesPending, isTmdbSeasonEpisodesPart } from "@/lib/media/season-episodes";
const identity = { seriesId: "10", seasonId: "20", seasonNumber: 1 };
const season = { type: "season", number: 1, sourceProvider: "tmdb", externalId: "20", titleSourceProvider: "tmdb", titleSourceExternalId: "10", facts: {} };
test("episodes distinguish pending from a successfully loaded empty season", () => {
  assert.equal(getSeasonEpisodes({}), null);
  assert.equal(getSeasonEpisodes({ episodes: null }), null);
  assert.deepEqual(getSeasonEpisodes({ episodes: [] }), []);
  assert.equal(isSeasonEpisodesPending("series", season), true);
  assert.equal(isSeasonEpisodesPending("series", { ...season, facts: { episodes: null } }), true);
  assert.equal(isSeasonEpisodesPending("series", { ...season, facts: { episodes: [], episodesSource: identity } }), false);
});
test("TMDB episode list and pending indicator apply only to regular series seasons", () => {
  assert.equal(isTmdbSeasonEpisodesPart("series", season), true);
  for (const part of [{ ...season, sourceProvider: "jikan" }, { ...season, sourceProvider: null }, { ...season, number: 0 }, { ...season, type: "album" }]) {
    assert.equal(isTmdbSeasonEpisodesPart("series", part), false);
    assert.equal(isSeasonEpisodesPending("series", part), false);
  }
  for (const mediaType of ["anime", "film", "music"]) assert.equal(isSeasonEpisodesPending(mediaType, season), false);
});
test("episode reader preserves source and orders episodes by number", () => {
  const episodes = [{ id: 2, number: 2, name: "Вторая", runtimeMinutes: null }, { id: 1, number: 1, name: "Первая", runtimeMinutes: 45 }];
  assert.deepEqual(getSeasonEpisodes({ episodes }), [episodes[1], episodes[0]]);
  assert.equal(episodes[0].number, 2);
  assert.equal(getSeasonEpisodes({ episodes })?.length, 2);
  assert.deepEqual(getSeasonEpisodes({ episodes: [...episodes, null, { id: -1 }, { id: 3, number: 3, name: "Bad runtime", runtimeMinutes: -1 }] }), [episodes[1], episodes[0]]);
});
test("episode runtimes use the track duration formatter in minutes and seconds", () => {
  assert.equal(formatSeasonEpisodeDuration(45), "45:00");
  assert.equal(formatSeasonEpisodeDuration(null), "—");
  assert.equal(formatSeasonEpisodeDuration(0), "0:00");
  assert.equal(formatSeasonEpisodeDuration(90), "90:00");
});
test("pending season outside the collapsed card range still marks the section", () => {
  const parts = [{ ...season, facts: { episodes: [], episodesSource: identity } }, { ...season, number: 2 }];
  assert.equal(parts.slice(0, 1).some(part => isSeasonEpisodesPending("series", part)), false);
  assert.equal(parts.some(part => isSeasonEpisodesPending("series", part)), true);
});

test("loaded episode identity must match current series, season and season number", () => {
  const episodes = [{ id: 1, number: 1, name: "Old series episode", runtimeMinutes: 45 }];
  const facts = { episodes, episodesSource: identity };
  assert.deepEqual(getSeasonEpisodes(facts, identity), episodes);
  assert.equal(isSeasonEpisodesPending("series", { ...season, facts }), false);
  for (const changed of [{ ...identity, seriesId: "11" }, { ...identity, seasonId: "21" }, { ...identity, seasonNumber: 2 }, { ...identity, seriesId: null }, { ...identity, seasonId: null }]) {
    assert.equal(getSeasonEpisodes(facts, changed), null);
  }
  assert.equal(getSeasonEpisodes({ episodes }, identity), null);
  assert.equal(getSeasonEpisodes({ episodes, episodesSource: null }, identity), null);
  assert.equal(getSeasonEpisodes({ episodes: [], episodesSource: identity }, { ...identity, seriesId: "11" }), null);
  assert.equal(isSeasonEpisodesPending("series", { ...season, titleSourceExternalId: "11", facts }), true);
  assert.equal(isSeasonEpisodesPending("series", { ...season, externalId: "21", facts }), true);
  assert.equal(isSeasonEpisodesPending("series", { ...season, number: 2, facts }), true);
});
test("switching parent or part provider never exposes old TMDB episodes or a pending cloud", () => {
  const facts = { episodes: [{ id: 1, number: 1, name: "Old", runtimeMinutes: null }], episodesSource: identity };
  for (const part of [{ ...season, titleSourceProvider: "jikan", facts }, { ...season, titleSourceProvider: null, facts }, { ...season, sourceProvider: "jikan", facts }]) {
    assert.equal(isTmdbSeasonEpisodesPart("series", part), false);
    assert.equal(isSeasonEpisodesPending("series", part), false);
  }
});
