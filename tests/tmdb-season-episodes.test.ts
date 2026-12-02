import assert from "node:assert/strict";
import { test } from "node:test";
import { describeTmdbSeasonSource, isTmdbId, normalizeTmdbSeasonEpisodes, parseSeasonEpisodesPayload, seasonEpisodesRetryDelay, tmdbSeasonRetryAfter, TmdbSeasonEpisodesError } from "../src/lib/providers/tmdb-season-episodes";

const identity = { seriesId: "1399", seasonId: "3624", seasonNumber: 1 };
const episode = (id = 10, number = 1) => ({ id, episode_number: number, name: " Episode ", show_id: 1399, season_number: 1, runtime: 45 });
const season = (episodes: unknown[] = [episode()]) => ({ id: 3624, season_number: 1, episodes });
const invalid = (value: unknown) => assert.throws(() => normalizeTmdbSeasonEpisodes(value, identity), error => error instanceof TmdbSeasonEpisodesError && error.code === "invalid-season-response" && !error.transient);

test("season descriptor binds the series, season identity and Russian locale", () => {
  assert.deepEqual(describeTmdbSeasonSource(identity), { providerCode: "tmdb", resourceType: "tv-season", externalId: "3624", apiMethod: "tv.season.details", requestParams: { seriesId: "1399", seasonNumber: 1, language: "ru-RU" } });
  for (const id of ["0", "-1", "01", "1/season/2", "1?language=en", "9007199254740992", "", 1, null]) assert.equal(isTmdbId(id), false);
  for (const value of [{ ...identity, seriesId: "../1" }, { ...identity, seasonId: "0" }, { ...identity, seasonNumber: 0 }, { ...identity, seasonNumber: 1.5 }]) assert.throws(() => describeTmdbSeasonSource(value), /INVALID_TMDB_SEASON_IDENTITY/);
});

test("normalization sorts episodes, trims names and treats absent or zero duration as unknown", () => {
  const values = [episode(20, 2), episode(10, 1), { ...episode(30, 3), runtime: null }, { ...episode(40, 4), runtime: 0 }, { ...episode(50, 5), runtime: undefined }];
  assert.deepEqual(normalizeTmdbSeasonEpisodes(season(values), identity), [
    { id: 10, number: 1, name: "Episode", runtimeMinutes: 45 }, { id: 20, number: 2, name: "Episode", runtimeMinutes: 45 },
    { id: 30, number: 3, name: "Episode", runtimeMinutes: null }, { id: 40, number: 4, name: "Episode", runtimeMinutes: null }, { id: 50, number: 5, name: "Episode", runtimeMinutes: null },
  ]);
  assert.deepEqual(normalizeTmdbSeasonEpisodes(season([]), identity), []);
});

test("wrong season or episode ownership and duplicate IDs or numbers reject the entire response", () => {
  for (const value of [null, [], {}, { ...season(), id: 3625 }, { ...season(), id: "3624" }, { ...season(), season_number: 2 }, { ...season(), episodes: null }, { id: 3624, season_number: 1 }]) invalid(value);
  for (const patch of [{ show_id: 1400 }, { show_id: undefined }, { season_number: 2 }, { season_number: undefined }, { id: 0 }, { id: "10" }, { episode_number: 0 }, { episode_number: 1.5 }, { name: " " }, { runtime: -1 }, { runtime: 2.5 }, { runtime: "45" }, { runtime: Number.NaN }]) invalid(season([{ ...episode(), ...patch }]));
  invalid(season([episode(10, 1), episode(10, 2)]));
  invalid(season([episode(10, 1), episode(20, 1)]));
  invalid(season([episode(), null]));
});

test("payload defaults and independent budget bounds survive durable checkpoint round trips", () => {
  assert.deepEqual(parseSeasonEpisodesPayload({}), { limit: 25, maxSeasons: 100, maxRuntimeSeconds: 120 });
  assert.deepEqual(parseSeasonEpisodesPayload({ limit: 200, maxSeasons: 1000, maxRuntimeSeconds: 240 }), { limit: 200, maxSeasons: 1000, maxRuntimeSeconds: 240 });
  assert.deepEqual(parseSeasonEpisodesPayload({ limit: 1, maxSeasons: 1, maxRuntimeSeconds: 10 }), { limit: 1, maxSeasons: 1, maxRuntimeSeconds: 10 });
  const payload = { limit: 25, maxSeasons: 100, maxRuntimeSeconds: 120, checkpoint: { attempts: 2, processed: 4, cached: 3, failed: 1, seasonsProcessed: 5, startedAt: "2026-12-01T10:00:00.000Z", stage: "resume" } };
  assert.deepEqual(parseSeasonEpisodesPayload(JSON.parse(JSON.stringify(payload))), payload);
  for (const value of [null, [], "payload", { extra: true }, { limit: 0 }, { limit: 201 }, { limit: 1.5 }, { limit: "25" }, { maxSeasons: 0 }, { maxSeasons: 1001 }, { maxRuntimeSeconds: 9 }, { maxRuntimeSeconds: 241 }]) assert.throws(() => parseSeasonEpisodesPayload(value), { code: "invalid-payload", retryable: false });
  for (const patch of [{ attempts: 26 }, { processed: -1 }, { cached: 0.5 }, { failed: "1" }, { seasonsProcessed: 101 }, { startedAt: "invalid" }, { stage: 1 }, { unknown: true }]) assert.throws(() => parseSeasonEpisodesPayload({ ...payload, checkpoint: { ...payload.checkpoint, ...patch } }), { code: "invalid-payload" });
  assert.throws(() => parseSeasonEpisodesPayload({ checkpoint: {} }), { code: "invalid-payload" });
});

test("retry delays honor shared Retry-After seconds or dates without losing permanent-error backoff", () => {
  const now = Date.parse("2026-12-01T10:00:00.000Z");
  for (const [value, expected] of [[" 17 ", 17], ["Tue, 01 Dec 2026 10:00:23 GMT", 23], ["Tue, 01 Dec 2026 09:00:00 GMT", 1], ["invalid", 60], [null, 60]] as const) assert.equal(tmdbSeasonRetryAfter(value, now), expected);
  assert.equal(seasonEpisodesRetryDelay(1, true), 60);
  assert.equal(seasonEpisodesRetryDelay(3, true), 240);
  assert.equal(seasonEpisodesRetryDelay(99, true), 86400);
  assert.equal(seasonEpisodesRetryDelay(1, false), 86400);
  assert.equal(seasonEpisodesRetryDelay(1, true, 600), 600);
});
