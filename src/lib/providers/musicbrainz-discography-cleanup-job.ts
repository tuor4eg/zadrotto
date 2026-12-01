import "server-only";
import { cleanupMusicBrainzDiscography } from "@/db/queries/musicbrainz-discography-cleanup";
import { JobError, type JobHandlerDefinition } from "@/lib/jobs/types";
import { MUSICBRAINZ_DISCOGRAPHY_CLEANUP_JOB, parseDiscographyCleanupPayload, type DiscographyCleanupPayload } from "./musicbrainz-discography-cleanup-model";

export const musicBrainzDiscographyCleanupHandler: JobHandlerDefinition<DiscographyCleanupPayload> = {
  type: MUSICBRAINZ_DISCOGRAPHY_CLEANUP_JOB, label: "Очистить дискографии музыкальных исполнителей", schedulable: false,
  defaultMaxAttempts: 3, defaultTimeoutSeconds: 300, parsePayload: parseDiscographyCleanupPayload,
  async execute({ payload, runId, lockToken, signal }) {
    if (!lockToken) throw new JobError("lease-lost", "Задача потеряла право выполнения.", { retryable: false });
    let current = payload;
    for (let batch = 0; batch < 10; batch++) {
      signal.throwIfAborted();
      const result = await cleanupMusicBrainzDiscography(current, { runId, lockToken }, signal);
      if (result.complete) return;
      current = { ...current, checkpoint: result.checkpoint };
    }
    throw new JobError("discography-cleanup-continue", "Следующая партия частей дискографии.", { deferSeconds: 1 });
  },
};
