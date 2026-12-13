import { snapshotItemError } from "@/lib/providers/snapshot-item-errors";

const ANILIST_DIAGNOSTIC_CODES = new Set([
  "INVALID_ANILIST_ROSTER", "INVALID_ANILIST_ID", "INCOMPLETE_ANILIST_STAFF", "INCOMPLETE_ANILIST_STUDIOS",
  "ANILIST_SOURCE_CHANGED", "CONFLICTING_ANILIST_IDENTITY", "ANILIST_GRAPHQL_ERROR", "ANILIST_MEDIA_MISSING",
]);

/** Store controlled codes, never an exception message containing a response body or credentials. */
export function buildAniListCreatorFailureActivity(input: { mediaItemId: number; title: string; runId?: number; error: unknown }) {
  const errorCode = input.error instanceof Error && ANILIST_DIAGNOSTIC_CODES.has(input.error.message)
    ? input.error.message : snapshotItemError(input.mediaItemId, input.error).code;
  return {
    action: "media.metadata-backfill.failed" as const,
    entityId: input.mediaItemId,
    entityLabel: input.title,
    message: `Не удалось загрузить состав создателей AniList. Причина: ${errorCode}.${input.runId ? ` Запуск #${input.runId}.` : ""}`,
    metadata: { provider: "anilist", stage: "creators", errorCode, runId: input.runId ?? null, retryable: true },
    severity: "warning" as const,
    status: "failure" as const,
  };
}
