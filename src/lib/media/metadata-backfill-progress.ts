import { isCoverProviderCode } from "@/lib/covers/types";
import { runMetadataBackfill, type MetadataJobContext, type MetadataJobItem, type MetadataJobResult, type MetadataJobStore, type MetadataMatchedSource } from "./metadata-jobs";

export type MetadataBackfillCheckpoint = {
  version: 1;
  itemIds: number[];
  completedIds: number[];
  matches: MetadataMatchedSource[];
  result: MetadataJobResult;
};

export function createMetadataBackfillCheckpoint(items: readonly MetadataJobItem[]): MetadataBackfillCheckpoint {
  return { version: 1, itemIds: items.map(item => item.id), completedIds: [], matches: [],
    result: { failed: 0, retryableFailed: 0, skipped: 0, updated: 0, updatedItems: [] } };
}

export function parseMetadataBackfillCheckpoint(value: unknown): MetadataBackfillCheckpoint | undefined {
  if (value === undefined) return undefined;
  const invalid = () => { throw new Error("INVALID_METADATA_BACKFILL_CHECKPOINT"); };
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const cp = value as MetadataBackfillCheckpoint;
  if (cp.version !== 1 || !Array.isArray(cp.itemIds) || cp.itemIds.length > 200
    || cp.itemIds.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(cp.itemIds).size !== cp.itemIds.length
    || !Array.isArray(cp.completedIds) || cp.completedIds.some(id => !cp.itemIds.includes(id))
    || new Set(cp.completedIds).size !== cp.completedIds.length
    || !Array.isArray(cp.matches) || cp.matches.length > cp.itemIds.length) return invalid();
  for (const match of cp.matches) {
    if (!match || !cp.itemIds.includes(match.mediaItemId) || typeof match.matchKey !== "string" || match.matchKey.length > 10000
      || !isCoverProviderCode(match.provider) || typeof match.externalId !== "string" || !match.externalId || match.externalId.length > 1000) return invalid();
  }
  if (new Set(cp.matches.map(match => match.mediaItemId)).size !== cp.matches.length) return invalid();
  const result = cp.result;
  if (!result || result.failed !== 0 || result.retryableFailed !== 0 || result.stopError !== undefined
    || !Number.isSafeInteger(result.updated) || result.updated < 0 || !Number.isSafeInteger(result.skipped) || result.skipped < 0
    || result.updated + result.skipped !== cp.completedIds.length
    || !Array.isArray(result.updatedItems) || result.updatedItems.length !== result.updated
    || result.updatedItems.some(item => !item || !cp.completedIds.includes(item.id) || typeof item.title !== "string")
    || new Set(result.updatedItems.map(item => item.id)).size !== result.updatedItems.length) return invalid();
  return structuredClone(cp);
}

/** Stable worklist and chosen matches survive a quota deferral; transient failures remain retryable. */
export async function runResumableMetadataBackfill(input: {
  checkpoint: MetadataBackfillCheckpoint;
  items: readonly MetadataJobItem[];
  context: MetadataJobContext;
  store: MetadataJobStore;
  signal?: AbortSignal;
  save: (checkpoint: MetadataBackfillCheckpoint) => Promise<void>;
}) {
  const cp = input.checkpoint;
  const persist = () => input.save(structuredClone(cp));
  const itemMap = new Map(input.items.map(item => [item.id, item]));
  // Removed, unpublished or search-disabled records are terminal for this frozen batch.
  for (const id of cp.itemIds) {
    if (!cp.completedIds.includes(id) && !itemMap.has(id)) {
      cp.completedIds.push(id);
      cp.result.skipped++;
    }
  }
  await persist();
  return runMetadataBackfill({
    ...input,
    items: cp.itemIds.filter(id => !cp.completedIds.includes(id)).map(id => itemMap.get(id)!),
    initialResult: cp.result,
    matchedSources: cp.matches,
    onMatch: async source => {
      cp.matches = [...cp.matches.filter(match => match.mediaItemId !== source.mediaItemId), source];
      await persist();
    },
    onCompleted: async (item, result) => {
      cp.completedIds.push(item.id);
      cp.matches = cp.matches.filter(match => match.mediaItemId !== item.id);
      // Error counters belong to the current attempt; only terminal outcomes are carried forward.
      cp.result = { ...structuredClone(result), failed: 0, retryableFailed: 0 };
      await persist();
    },
  });
}
