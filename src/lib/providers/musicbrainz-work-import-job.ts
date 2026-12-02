import "server-only";
import { getMusicBrainzWorkReleases, MUSICBRAINZ_WORK_IMPORT_JOB } from "@/db/queries/musicbrainz-works";
import { JobError, type JobHandlerDefinition } from "@/lib/jobs/types";
import { validateMusicBrainzId } from "./musicbrainz-adapter";
import { importMusicBrainzAlbums } from "./musicbrainz-album-import";

type Payload = { mediaItemId: number; anchorMbid: string };

export const musicBrainzWorkImportHandler: JobHandlerDefinition<Payload> = {
  type: MUSICBRAINZ_WORK_IMPORT_JOB,
  label: "Загрузка релизов музыкального произведения",
  schedulable: false,
  defaultMaxAttempts: 3,
  defaultTimeoutSeconds: 300,
  parsePayload(value) {
    const data = value as Partial<Payload> | null;
    if (!data || !Number.isSafeInteger(data.mediaItemId) || !data.mediaItemId || data.mediaItemId < 1 || typeof data.anchorMbid !== "string") {
      throw new JobError("invalid-payload", "Требуются запись и MBID исходного релиза.", { retryable: false });
    }
    return { mediaItemId: data.mediaItemId, anchorMbid: validateMusicBrainzId(data.anchorMbid) };
  },
  async execute({ payload, runId, lockToken, signal }) {
    if (!lockToken) throw new JobError("lease-lost", "Задача потеряла право выполнения.", { retryable: false });
    signal.throwIfAborted();
    const rows = await getMusicBrainzWorkReleases(payload.mediaItemId);
    const confirmed = rows.filter(row => !row.excluded).map(row => row.mbid);
    if (!confirmed.includes(payload.anchorMbid)) return;
    try {
      await importMusicBrainzAlbums({
        mediaItemId: payload.mediaItemId,
        workAnchorMbid: payload.anchorMbid,
        releaseGroupMbids: confirmed,
        actor: { kind: "system" },
        jobGuard: { runId, lockToken },
        signal,
      });
    } catch (error) {
      if (error instanceof Error && ["PROVIDER_SOURCE_CHANGED", "SNAPSHOT_ENTITY_NOT_FOUND"].includes(error.message)) return;
      throw error;
    }
  },
};
