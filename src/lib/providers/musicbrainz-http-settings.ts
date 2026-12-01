export const MUSICBRAINZ_HTTP_INTERVAL_SECONDS = { min: 2, max: 3600, defaultValue: 10 } as const;

export function resolveMusicBrainzHttpIntervalSeconds(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value)
    && value >= MUSICBRAINZ_HTTP_INTERVAL_SECONDS.min && value <= MUSICBRAINZ_HTTP_INTERVAL_SECONDS.max
    ? value : MUSICBRAINZ_HTTP_INTERVAL_SECONDS.defaultValue;
}
