import { JobError } from "@/lib/jobs/types";
import { validateMusicBrainzId } from "./musicbrainz-adapter";
import type { MusicBrainzDiscographyCursor } from "./musicbrainz-sql";

export const MUSICBRAINZ_DISCOGRAPHY_JOB = "media.musicbrainz-discography";
export const MUSICBRAINZ_DISCOGRAPHY_BACKFILL_JOB = "media.musicbrainz-discography-backfill";
export type DiscographyCheckpoint = { cursor: MusicBrainzDiscographyCursor | null; processed: number; editionWarnings: number; complete: boolean };
export type DiscographyPayload = { mediaItemId: number; artistMbid: string; checkpoint?: DiscographyCheckpoint };
export type DiscographyBackfillPayload = { batchSize: number; checkpoint?: { afterId: number; throughId: number; processed: number; enqueued: number } };
const integer = (value: unknown, min = 0): value is number => Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= 2147483647;
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const invalid = () => new JobError("invalid-payload", "Некорректные параметры загрузки дискографии.", { retryable: false });
export function parseDiscographyPayload(value: unknown): DiscographyPayload {
  const row = record(value);
  if (!integer(row.mediaItemId, 1) || typeof row.artistMbid !== "string" || Object.keys(row).some(key => !["mediaItemId", "artistMbid", "checkpoint"].includes(key))) throw invalid();
  let artistMbid: string;
  try { artistMbid = validateMusicBrainzId(row.artistMbid); } catch { throw invalid(); }
  let checkpoint: DiscographyCheckpoint | undefined;
  if (row.checkpoint !== undefined) {
    const cp = record(row.checkpoint);
    if (!integer(cp.processed) || !integer(cp.editionWarnings) || typeof cp.complete !== "boolean" || Object.keys(cp).some(key => !["cursor", "processed", "editionWarnings", "complete"].includes(key))) throw invalid();
    let cursor: MusicBrainzDiscographyCursor | null = null;
    if (cp.cursor !== null) {
      const c = record(cp.cursor);
      if (typeof c.id !== "string" || c.date !== null && (typeof c.date !== "string" || !/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(c.date)) || Object.keys(c).some(key => !["id", "date"].includes(key))) throw invalid();
      try { cursor = { id: validateMusicBrainzId(c.id), date: c.date as string | null }; } catch { throw invalid(); }
    }
    checkpoint = { cursor, processed: cp.processed, editionWarnings: cp.editionWarnings, complete: cp.complete };
  }
  return { mediaItemId: row.mediaItemId, artistMbid, ...(checkpoint ? { checkpoint } : {}) };
}
export function parseDiscographyBackfillPayload(value: unknown): DiscographyBackfillPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const row = record(value), batchSize = row.batchSize ?? 25;
  if (!integer(batchSize, 1) || batchSize > 100 || Object.keys(row).some(key => !["batchSize", "checkpoint"].includes(key))) throw invalid();
  if (row.checkpoint === undefined) return { batchSize };
  const cp = record(row.checkpoint);
  if (![cp.afterId, cp.throughId, cp.processed, cp.enqueued].every(n => integer(n)) || Number(cp.afterId) > Number(cp.throughId)
    || Object.keys(cp).some(key => !["afterId", "throughId", "processed", "enqueued"].includes(key))) throw invalid();
  return { batchSize, checkpoint: { afterId: Number(cp.afterId), throughId: Number(cp.throughId), processed: Number(cp.processed), enqueued: Number(cp.enqueued) } };
}
