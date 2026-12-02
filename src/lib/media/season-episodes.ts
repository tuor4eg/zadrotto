import { formatTrackDuration } from "./album-tracklist";

export type SeasonEpisode = { id: number; number: number; name: string; runtimeMinutes: number | null };
export type SeasonEpisodesIdentity = { seriesId: string | null; seasonId: string | null; seasonNumber: number };
type SeasonPart = { type: string; number: number; sourceProvider: string | null; externalId: string | null; titleSourceProvider: string | null; titleSourceExternalId: string | null };
export function isTmdbSeasonEpisodesPart(mediaType: string, part: SeasonPart) {
  return mediaType === "series" && part.type === "season" && part.sourceProvider === "tmdb" && part.titleSourceProvider === "tmdb" && part.number > 0;
}
export function isSeasonEpisodesPending(mediaType: string, part: SeasonPart & { facts: Record<string, unknown> }) {
  return isTmdbSeasonEpisodesPart(mediaType, part) && getSeasonEpisodes(part.facts, {
    seriesId: part.titleSourceExternalId, seasonId: part.externalId, seasonNumber: part.number,
  }) === null;
}
/** An absent collection is pending; a saved empty array is a completed empty season. */
export function getSeasonEpisodes(facts: Record<string, unknown>, expectedIdentity?: SeasonEpisodesIdentity): SeasonEpisode[] | null {
  if (!Array.isArray(facts.episodes)) return null;
  if (expectedIdentity) {
    const source = facts.episodesSource;
    if (!expectedIdentity.seriesId || !expectedIdentity.seasonId || !source || typeof source !== "object" || Array.isArray(source)) return null;
    const identity = source as Record<string, unknown>;
    if (identity.seriesId !== expectedIdentity.seriesId || identity.seasonId !== expectedIdentity.seasonId || identity.seasonNumber !== expectedIdentity.seasonNumber) return null;
  }
  return facts.episodes.filter((value): value is SeasonEpisode => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const episode = value as Record<string, unknown>;
    return Number.isSafeInteger(episode.id) && Number(episode.id) > 0
      && Number.isSafeInteger(episode.number) && Number(episode.number) >= 0 && typeof episode.name === "string"
      && (episode.runtimeMinutes === null || typeof episode.runtimeMinutes === "number" && Number.isFinite(episode.runtimeMinutes) && episode.runtimeMinutes >= 0);
  }).sort((a, b) => a.number - b.number || a.id - b.id);
}
export function formatSeasonEpisodeDuration(runtimeMinutes: number | null) {
  return formatTrackDuration(runtimeMinutes === null ? null : runtimeMinutes * 60_000);
}
