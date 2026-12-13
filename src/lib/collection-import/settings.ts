export const DEFAULT_KINOPOISK_REQUEST_TIMEOUT_SECONDS = 10;
export const MIN_KINOPOISK_REQUEST_TIMEOUT_SECONDS = 5;
export const MAX_KINOPOISK_REQUEST_TIMEOUT_SECONDS = 120;

export function isKinopoiskRequestTimeoutSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value)
    && value >= MIN_KINOPOISK_REQUEST_TIMEOUT_SECONDS && value <= MAX_KINOPOISK_REQUEST_TIMEOUT_SECONDS;
}

export const DEFAULT_COLLECTION_IMPORT_LIMITS = {
  minIntervalMinutes: 30,
  maxStartsPerDay: 5,
  maxConcurrentImports: 2,
  maxQueuedImports: 20,
};

export const COLLECTION_IMPORT_LIMIT_FIELDS = [
  { key: "minIntervalMinutes", min: 1, max: 10080, label: "Интервал между запусками автора, минут" },
  { key: "maxStartsPerDay", min: 1, max: 1000, label: "Запусков автора за 24 часа" },
  { key: "maxConcurrentImports", min: 1, max: 20, label: "Одновременно выполняющихся импортов" },
  { key: "maxQueuedImports", min: 1, max: 1000, label: "Импортов в очереди" },
] as const;

export type CollectionImportLimitKey = keyof typeof DEFAULT_COLLECTION_IMPORT_LIMITS;

export function isCollectionImportLimit(key: CollectionImportLimitKey, value: unknown): value is number {
  const field = COLLECTION_IMPORT_LIMIT_FIELDS.find((field) => field.key === key);
  return field !== undefined && typeof value === "number" && Number.isInteger(value)
    && value >= field.min && value <= field.max;
}
