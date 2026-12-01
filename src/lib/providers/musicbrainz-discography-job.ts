import "server-only";
import { eq } from "drizzle-orm";
import { jobRuns } from "@/db/schema";
import { enqueueMusicBrainzDiscography, getMusicBrainzDiscographySource, musicBrainzDiscographyBatch, musicBrainzDiscographyUpperId } from "@/db/queries/musicbrainz-discography";
import { withSnapshotJobGuard, type SnapshotJobGuard } from "@/db/queries/provider-snapshots";
import { JobError, type JobHandlerDefinition } from "@/lib/jobs/types";
import { importMusicBrainzAlbums } from "./musicbrainz-album-import";
import { getMusicBrainzArtistAlbums } from "./musicbrainz-sql";
import { MUSICBRAINZ_DISCOGRAPHY_JOB, MUSICBRAINZ_DISCOGRAPHY_BACKFILL_JOB, parseDiscographyPayload, parseDiscographyBackfillPayload, type DiscographyPayload, type DiscographyBackfillPayload } from "./musicbrainz-discography-model";

const defaults = { source: getMusicBrainzDiscographySource, albums: getMusicBrainzArtistAlbums, apply: importMusicBrainzAlbums };
/** One page per lease. Import commits the cursor atomically with parts and RAW links. */
export async function runMusicBrainzDiscography(payload: DiscographyPayload, guard: SnapshotJobGuard, signal: AbortSignal, dependencies: Partial<typeof defaults> = {}) {
  const d = { ...defaults, ...dependencies };
  signal.throwIfAborted();
  const source = await d.source(payload.mediaItemId);
  if (source?.mediaType !== "music" || source.provider !== "musicbrainz" || source.artistMbid !== payload.artistMbid) {
    throw new JobError("source-changed", "Источник музыкальной записи изменён или запись удалена.", { retryable: false });
  }
  const previous = payload.checkpoint ?? { cursor: null, processed: 0, editionWarnings: 0, complete: false };
  if (previous.complete) return;
  const page = await d.albums(payload.artistMbid, { officialOnly: true, ...(previous.cursor ? { cursor: previous.cursor } : {}) });
  signal.throwIfAborted();
  const checkpoint = { cursor: page.nextCursor, processed: previous.processed + page.albums.length,
    editionWarnings: previous.editionWarnings + page.albums.filter(album => album.release_status !== "Official" || !album.release_mbid).length,
    complete: page.nextCursor === null };
  await d.apply({ mediaItemId: payload.mediaItemId, artistMbid: payload.artistMbid, releaseGroupMbids: page.albums.map(album => album.id),
    actor: { kind: "system" }, signal, jobGuard: guard, checkpoint: { ...payload, checkpoint } });
  if (!checkpoint.complete) throw new JobError("discography-continue", "Следующая страница дискографии.", { deferSeconds: 1 });
}
function discographyFailure(error: unknown): never {
  if (error instanceof JobError) throw error;
  const code = error instanceof Error ? error.message : "";
  const permanent = ["PROVIDER_SOURCE_CHANGED", "SNAPSHOT_ENTITY_NOT_FOUND", "MUSICBRAINZ_ALBUM_ARTIST_MISMATCH", "INVALID_MUSICBRAINZ_ID"].includes(code);
  throw new JobError(permanent ? "source-changed" : "discography-unavailable", permanent ? "Источник музыкальной записи изменён или данные релиза не соответствуют исполнителю." : "Не удалось загрузить дискографию MusicBrainz.", { retryable: !permanent });
}
export const musicBrainzDiscographyHandler: JobHandlerDefinition<DiscographyPayload> = {
  type: MUSICBRAINZ_DISCOGRAPHY_JOB, label: "Загрузка дискографии исполнителя", schedulable: false,
  defaultMaxAttempts: 3, defaultTimeoutSeconds: 300, parsePayload: parseDiscographyPayload,
  async execute({ payload, runId, lockToken, signal }) {
    if (!lockToken) throw new JobError("lease-lost", "Задача потеряла право выполнения.", { retryable: false });
    try { await runMusicBrainzDiscography(payload, { runId, lockToken }, signal); }
    catch (error) { signal.throwIfAborted(); discographyFailure(error); }
  },
};
export const musicBrainzDiscographyBackfillHandler: JobHandlerDefinition<DiscographyBackfillPayload> = {
  type: MUSICBRAINZ_DISCOGRAPHY_BACKFILL_JOB, label: "Заполнить дискографии музыкальных исполнителей", schedulable: false,
  defaultMaxAttempts: 3, defaultTimeoutSeconds: 300, parsePayload: parseDiscographyBackfillPayload,
  async execute({ payload, runId, lockToken, signal }) {
    if (!lockToken) throw new JobError("lease-lost", "Задача потеряла право выполнения.", { retryable: false });
    signal.throwIfAborted();
    const previous = payload.checkpoint ?? { afterId: 0, throughId: await musicBrainzDiscographyUpperId(), processed: 0, enqueued: 0 };
    const rows = await musicBrainzDiscographyBatch({ ...previous, batchSize: payload.batchSize });
    const guard = { runId, lockToken };
    await withSnapshotJobGuard(guard, async tx => {
      let enqueued = 0;
      for (const row of rows.slice(0, payload.batchSize)) {
        signal.throwIfAborted();
        if (row.artistMbid && await enqueueMusicBrainzDiscography(tx, row.id, row.artistMbid)) enqueued++;
      }
      const processed = rows.slice(0, payload.batchSize);
      const checkpoint = { ...previous, afterId: processed.at(-1)?.id ?? previous.throughId,
        processed: previous.processed + processed.length, enqueued: previous.enqueued + enqueued };
      await tx.update(jobRuns).set({ payload: { ...payload, checkpoint }, updatedAt: new Date() }).where(eq(jobRuns.id, runId));
      signal.throwIfAborted();
    });
    if (rows.length > payload.batchSize) throw new JobError("discography-backfill-continue", "Следующая партия музыкальных записей.", { deferSeconds: 1 });
  },
};
