export const DEFAULT_KINOPOISK_REQUEST_TIMEOUT_SECONDS = 10;
export const MIN_KINOPOISK_REQUEST_TIMEOUT_SECONDS = 5;
export const MAX_KINOPOISK_REQUEST_TIMEOUT_SECONDS = 120;

export function isKinopoiskRequestTimeoutSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value)
    && value >= MIN_KINOPOISK_REQUEST_TIMEOUT_SECONDS && value <= MAX_KINOPOISK_REQUEST_TIMEOUT_SECONDS;
}
