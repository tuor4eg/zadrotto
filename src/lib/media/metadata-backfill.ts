import { backfillAniListCreators } from "./anilist-creators-backfill";
import "server-only"

import { getMediaItemsMissingMetadata, getMetadataBackfillItemsByIds } from "@/db/queries/media-item-metadata"
import { createMetadataJobStore } from "@/lib/media/metadata-job-store"
import { createMetadataProviderJobContext } from "@/lib/media/metadata-provider-fetch"
import { type MetadataJobResult } from "@/lib/media/metadata-jobs"

import { createMetadataBackfillCheckpoint, runResumableMetadataBackfill, type MetadataBackfillCheckpoint } from "./metadata-backfill-progress"
import { saveMetadataBackfillCheckpoint } from "@/db/queries/metadata-backfill-progress"

export type MetadataBackfillPayload = {
  backfillCheckpoint?: MetadataBackfillCheckpoint
  force?: boolean
  mediaType?: string
  creatorsOnly?: boolean
  afterId?: number
  partsOnly?: boolean
  limit?: number
  mediaItemId?: number
  quotaReserve?: number
}

export async function backfillMediaMetadata(input: {
  backfillCheckpoint?: MetadataBackfillCheckpoint
  signal?: AbortSignal
  attempt?: number
  force?: boolean
  mediaType?: string
  creatorsOnly?: boolean
  afterId?: number
  partsOnly?: boolean
  limit?: number
  mediaItemId?: number
  quotaReserve?: number
  lockToken?: string
  runId?: number
} = {}): Promise<MetadataJobResult> {
  input.signal?.throwIfAborted()
  if (input.creatorsOnly) return backfillAniListCreators(input);
  const guard = input.runId && input.lockToken ? { runId: input.runId, lockToken: input.lockToken } : undefined;
  const items = input.backfillCheckpoint
    ? await getMetadataBackfillItemsByIds(input.backfillCheckpoint.itemIds.filter(id => !input.backfillCheckpoint!.completedIds.includes(id)), input)
    : await getMediaItemsMissingMetadata({
    limit: input.mediaItemId ? 1 : input.limit ?? 25,
    mediaItemId: input.mediaItemId,
    partsOnly: input.partsOnly,
    force: input.force,
    mediaType: input.mediaType,
  })
  const includeAnimeCreators = !input.partsOnly && (!input.mediaType || input.mediaType === "anime") && !input.mediaItemId;

  const context = await createMetadataProviderJobContext(input.quotaReserve ?? 100, input.runId && input.lockToken ? {runId:input.runId,lockToken:input.lockToken} : undefined, input.signal)
  const checkpoint = input.backfillCheckpoint ?? createMetadataBackfillCheckpoint(items);
  const result = await runResumableMetadataBackfill({
    checkpoint,
    save: async value => { if (guard) await saveMetadataBackfillCheckpoint(guard, value); },
    context,
    signal: input.signal,
    items,
    store: createMetadataJobStore({
      attempt: input.attempt ?? 1,
      runId: input.runId ?? null,
      lockToken: input.lockToken,
    }),
  })
  if (!includeAnimeCreators || result.retryableFailed || result.stopError) return result;
  const creators = await backfillAniListCreators({...input, creatorsOnly:true});
  return {
    failed:result.failed+creators.failed,retryableFailed:result.retryableFailed+creators.retryableFailed,
    skipped:result.skipped+creators.skipped,updated:result.updated+creators.updated,
    updatedItems:[...result.updatedItems,...creators.updatedItems],...(creators.stopError?{stopError:creators.stopError}:{}),
  };
}
