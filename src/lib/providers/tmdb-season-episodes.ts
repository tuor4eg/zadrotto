import { JobError } from "@/lib/jobs/types";
import type { SnapshotDescriptor } from "./types";

export const TMDB_SEASON_EPISODES_JOB = "media.tmdb-season-episodes";
export const TMDB_SEASON_REFRESH_MS = 86_400_000;
export type SeasonIdentity = { seriesId: string; seasonId: string; seasonNumber: number };
import type { SeasonEpisode } from "@/lib/media/season-episodes";
export type { SeasonEpisode } from "@/lib/media/season-episodes";
export type SeasonEpisodesError = { code: string; at: string; attempts: number; nextRetryAt: string; source: SeasonIdentity };
export type SeasonEpisodesCheckpoint = { attempts: number; processed: number; cached: number; failed: number; seasonsProcessed: number; startedAt: string; stage?: string };
export type SeasonEpisodesPayload = { limit: number; maxSeasons: number; maxRuntimeSeconds: number; checkpoint?: SeasonEpisodesCheckpoint };
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
export function isTmdbId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
}
export function describeTmdbSeasonSource(identity: SeasonIdentity): SnapshotDescriptor {
  if (!isTmdbId(identity.seriesId) || !isTmdbId(identity.seasonId) || !positive(identity.seasonNumber)) throw new Error("INVALID_TMDB_SEASON_IDENTITY");
  return { providerCode: "tmdb", resourceType: "tv-season", externalId: identity.seasonId, apiMethod: "tv.season.details", requestParams: { seriesId: identity.seriesId, seasonNumber: identity.seasonNumber, language: "ru-RU" } };
}
export class TmdbSeasonEpisodesError extends Error {
  constructor(readonly code: string, readonly transient = false, readonly retryAfterSeconds = 0) { super(code); }
}
export function normalizeTmdbSeasonEpisodes(value: unknown, identity: SeasonIdentity): SeasonEpisode[] {
  describeTmdbSeasonSource(identity);
  const row = record(value);
  const invalid = () => { throw new TmdbSeasonEpisodesError("invalid-season-response"); };
  if (row.id !== Number(identity.seasonId) || row.season_number !== identity.seasonNumber || !Array.isArray(row.episodes)) return invalid();
  const ids = new Set<number>(), numbers = new Set<number>();
  return row.episodes.map(raw => {
    const episode = record(raw);
    if (!positive(episode.id) || !positive(episode.episode_number) || typeof episode.name !== "string" || !episode.name.trim()
      || episode.show_id !== Number(identity.seriesId) || episode.season_number !== identity.seasonNumber
      || ids.has(episode.id) || numbers.has(episode.episode_number)
      || episode.runtime !== null && episode.runtime !== undefined && (!Number.isSafeInteger(episode.runtime) || Number(episode.runtime) < 0)) return invalid();
    ids.add(episode.id); numbers.add(episode.episode_number);
    return { id: episode.id, number: episode.episode_number, name: episode.name.trim(), runtimeMinutes: positive(episode.runtime) ? episode.runtime : null };
  }).sort((a, b) => a.number - b.number);
}
export function tmdbSeasonRetryAfter(value: string | null, now = Date.now()) {
  if (!value?.trim()) return 60;
  const seconds = /^\d+$/.test(value.trim()) ? Number(value) : (Date.parse(value) - now) / 1000;
  return Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : 60;
}
export function seasonEpisodesRetryDelay(attempts: number, transient: boolean, retryAfterSeconds = 0) {
  return Math.max(retryAfterSeconds, transient ? Math.min(86400, 60 * 2 ** Math.min(11, Math.max(0, attempts - 1))) : 86400);
}
export function parseSeasonEpisodesPayload(value: unknown): SeasonEpisodesPayload {
  const row = record(value), limit = row.limit ?? 25, maxSeasons = row.maxSeasons ?? 100, maxRuntimeSeconds = row.maxRuntimeSeconds ?? 120;
  const invalid = () => { throw new JobError("invalid-payload", "Некорректные параметры заполнения серий.", { retryable: false }); };
  if (!value || Array.isArray(value) || typeof value !== "object" || Object.keys(row).some(k => !["limit", "maxSeasons", "maxRuntimeSeconds", "checkpoint"].includes(k))
    || !positive(limit) || limit > 200 || !positive(maxSeasons) || maxSeasons > 1000 || !positive(maxRuntimeSeconds) || maxRuntimeSeconds < 10 || maxRuntimeSeconds > 240) return invalid();
  if (row.checkpoint === undefined) return { limit, maxSeasons, maxRuntimeSeconds };
  const cp = record(row.checkpoint);
  if (["attempts", "processed", "cached", "failed", "seasonsProcessed"].some(k => !Number.isSafeInteger(cp[k]) || Number(cp[k]) < 0)
    || Number(cp.attempts) > limit || Number(cp.seasonsProcessed) > maxSeasons || typeof cp.startedAt !== "string" || !Number.isFinite(Date.parse(cp.startedAt))
    || cp.stage !== undefined && typeof cp.stage !== "string"
    || Object.keys(cp).some(k => !["attempts", "processed", "cached", "failed", "seasonsProcessed", "startedAt", "stage"].includes(k))) return invalid();
  return { limit, maxSeasons, maxRuntimeSeconds, checkpoint: cp as SeasonEpisodesCheckpoint };
}
