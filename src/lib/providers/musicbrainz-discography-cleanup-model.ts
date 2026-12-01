import { JobError } from "@/lib/jobs/types";
import { isImportableMusicBrainzRelease } from "./musicbrainz-release-policy";

export const MUSICBRAINZ_DISCOGRAPHY_CLEANUP_JOB = "media.musicbrainz-discography-cleanup";
export type CleanupCheckpoint = { afterId: number; throughId: number; processed: number; removed: number; skippedUnknown: number; skippedProtected: number };
export type DiscographyCleanupPayload = { batchSize: number; checkpoint?: CleanupCheckpoint };
export function parseDiscographyCleanupPayload(value: unknown): DiscographyCleanupPayload {
  const invalid = () => new JobError("invalid-payload", "Некорректные параметры очистки дискографий.", { retryable: false });
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const row = value as Record<string, unknown>, batchSize = row.batchSize ?? 25;
  const integer = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 2147483647;
  if (!integer(batchSize) || batchSize < 1 || batchSize > 100 || Object.keys(row).some(key => !["batchSize", "checkpoint"].includes(key))) throw invalid();
  if (row.checkpoint === undefined) return { batchSize };
  if (!row.checkpoint || typeof row.checkpoint !== "object" || Array.isArray(row.checkpoint)) throw invalid();
  const cp = row.checkpoint as Record<string, unknown>;
  const keys = ["afterId", "throughId", "processed", "removed", "skippedUnknown", "skippedProtected"];
  if (Object.keys(cp).length !== keys.length || keys.some(key => !integer(cp[key])) || Object.keys(cp).some(key => !keys.includes(key)) || Number(cp.afterId) > Number(cp.throughId)) throw invalid();
  return { batchSize, checkpoint: cp as CleanupCheckpoint };
}
/** Only complete SQL release-group evidence can prove eligibility or exclusion. */
export function musicBrainzCleanupDecision(payload: unknown, externalId: string): "keep" | "remove" | "unknown" {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return "unknown";
  const raw = payload as Record<string, unknown>;
  if (raw.id !== externalId || typeof raw.has_official_release !== "boolean" || typeof raw.primary_type !== "string" || !Array.isArray(raw.secondary_types) || raw.secondary_types.some(type => typeof type !== "string")) return "unknown";
  return isImportableMusicBrainzRelease(raw) ? "keep" : "remove";
}
