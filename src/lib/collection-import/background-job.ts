import { getCollectionImportSettings } from "@/db/queries/collection-imports";
import "server-only";

import { and, asc, eq, isNull } from "drizzle-orm";
import { db, dbClient } from "@/db";
import { withSnapshotJobGuard } from "@/db/queries/provider-snapshots";
import type { DbTransaction } from "@/db/transaction";
import { collectionImportEntries, collectionImports } from "@/db/schema";
import { ProviderRequestDeferredError } from "@/lib/covers/provider-request-budget";
import { JobError, type JobHandlerDefinition } from "@/lib/jobs/types";
import { COLLECTION_IMPORT_JOB, previewForResolution } from "./background-model";
import { downloadSlice } from "./kinopoisk/download-slice";
import { matchKinopoiskCollection } from "./kinopoisk/matching";
import type { Resolution, TmdbLookupCheckpoint } from "./kinopoisk/resolve";

const MATCH_BATCH = 10;
const LOCK = "collection-import.background";
type MatchSliceResult = {
  results: Resolution[];
  requests: number;
  durationMs: number;
  checkpoints?: readonly TmdbLookupCheckpoint[];
  deferred?: ReadonlyMap<number, ProviderRequestDeferredError>;
};
const services: { download: typeof downloadSlice; match: (...args: Parameters<typeof matchKinopoiskCollection>) => Promise<MatchSliceResult> } = { download: downloadSlice, match: matchKinopoiskCollection };

export const collectionImportHandler: JobHandlerDefinition<{ importId: string; authorId: number }> = {
  type: COLLECTION_IMPORT_JOB,
  label: "Импорт коллекции Кинопоиска",
  schedulable: false,
  parsePayload(value) {
    const payload = value as { importId?: unknown; authorId?: unknown } | null;
    if (typeof payload?.importId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(payload.importId)
      || typeof payload.authorId !== "number" || !Number.isSafeInteger(payload.authorId) || payload.authorId < 1) {
      throw new JobError("invalid-payload", "Некорректные параметры импорта.", { retryable: false });
    }
    return { importId: payload.importId, authorId: payload.authorId };
  },
  execute: executeImportSlice,
};

export async function executeImportSlice(
  { payload, runId, lockToken, signal }: Parameters<typeof collectionImportHandler.execute>[0],
  dependencies = services,
) {
  if (!lockToken) throw new JobError("lease-lost", "Аренда задачи отсутствует.", { retryable: false });
  const session = await dbClient.reserve();
  try {
    signal.throwIfAborted();
    const settings = await getCollectionImportSettings();
    let acquiredSlot: string | undefined;
    for (let slot = 0; slot < settings.maxConcurrentImports; slot++) {
      const key = slot === 0 ? LOCK : `${LOCK}.${slot}`;
      const [lock] = await session<{ acquired: boolean }[]>`select pg_try_advisory_lock(hashtextextended(${key}, 0)) as acquired`;
      if (lock.acquired) { acquiredSlot = key; break; }
    }
    if (!acquiredSlot) throw new JobError("import-waiting", "Импорт ожидает свободного worker.", { deferSeconds: 5 });

    try {
      const completed = await processSlice(payload, { runId, lockToken }, signal, dependencies);
      if (!completed) throw new JobError("import-continuation", "Пачка сохранена, импорт продолжится из очереди.", { deferSeconds: 2 });
    } catch (error) {
      if (!(error instanceof ProviderRequestDeferredError)) throw error;
      throw new JobError(error.code, "Импорт ожидает доступности TMDB.", { deferSeconds: error.retryAfterSeconds });
    } finally {
      await session`select pg_advisory_unlock(hashtextextended(${acquiredSlot}, 0))`;
    }
  } finally {
    session.release();
  }
}

async function processSlice(
  payload: { importId: string; authorId: number },
  guard: { runId: number; lockToken: string },
  signal: AbortSignal,
  dependencies: typeof services,
) {
  const identity = and(eq(collectionImports.id, payload.importId), eq(collectionImports.authorId, payload.authorId), eq(collectionImports.runId, guard.runId));
  const read = async () => {
    const [row] = await db.select().from(collectionImports).where(identity);
    if (!row) throw new JobError("import-gone", "Импорт удалён.", { retryable: false });
    return row;
  };
  const task = await read();
  if (task.stage === "ready" || task.stage === "applied") return true;
  if (task.stage === "applying") {
    const { applyImportSlice } = await import("./apply");
    return applyImportSlice(task, guard, signal);
  }

  const save = async (work: (tx: DbTransaction) => Promise<void>) =>
    withSnapshotJobGuard(guard, async (tx) => {
      signal.throwIfAborted();
      const [current] = await tx.select({ id: collectionImports.id }).from(collectionImports).where(identity).for("update");
      if (!current) throw new JobError("import-gone", "Импорт удалён.", { retryable: false });
      await work(tx);
      signal.throwIfAborted();
    });

  if (task.stage === "download") {
    const settings = await getCollectionImportSettings();
    const result = await dependencies.download(task.profileId, task, signal, undefined, settings.kinopoiskRequestTimeoutSeconds);
    const stage = !result.complete ? "download" : result.checkpoint.total === 0 ? "ready" : "match";
    await save(async (tx) => {
      if (result.entries.length) {
        const inserted = await tx.insert(collectionImportEntries).values(result.entries.map((entry, index) => ({
          importId: task.id, position: task.downloaded + index + 1, externalId: entry.externalId, entry,
        }))).onConflictDoNothing().returning({ position: collectionImportEntries.position });
        if (inserted.length !== result.entries.length) {
          throw new JobError("incomplete_collection", "Повтор идентификатора на страницах коллекции.", { retryable: false });
        }
      }
      await tx.update(collectionImports).set({
        ...result.checkpoint, stage, errors: task.errors + result.warnings, httpRequests: task.httpRequests + result.requests,
      }).where(identity);
    });
    return stage === "ready";
  }

  const rows = await db.select({
    position: collectionImportEntries.position,
    entry: collectionImportEntries.entry,
    tmdbCheckpoint: collectionImportEntries.tmdbCheckpoint,
  }).from(collectionImportEntries).where(and(eq(collectionImportEntries.importId, task.id), isNull(collectionImportEntries.category)))
    .orderBy(asc(collectionImportEntries.position)).limit(MATCH_BATCH);
  if (!rows.length) throw new JobError("incomplete_collection", "Нарушена последовательность записей.", { retryable: false });
  const matched = await dependencies.match(rows.map(({ entry }) => entry), signal, 10_000, rows.map(({ tmdbCheckpoint }) => tmdbCheckpoint));
  const failures = matched.results.filter(
    (result, index): result is Extract<Resolution, { status: "error" }> => result.status === "error" && !matched.deferred?.has(index),
  );
  if (failures.length) {
    const counts = new Map<string, number>();
    for (const { stage, code } of failures) {
      const key = `${stage}:${code}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    console.warn("Collection import matching errors", {
      importId: task.id,
      runId: guard.runId,
      firstPosition: rows[0].position,
      batchSize: rows.length,
      tmdbRequests: matched.requests,
      durationMs: matched.durationMs,
      errors: Object.fromEntries(counts),
    });
  }
  const isStorageFailure = (result: Resolution) => result.status === "error" && (result.stage === "local" || result.stage === "wikidata");
  const previews = matched.results.map((result, index) => matched.deferred?.has(index) || isStorageFailure(result) ? null : previewForResolution(result));
  const processed = task.processed + previews.filter(Boolean).length;
  const complete = processed === task.total;
  await save(async (tx) => {
    for (const [index, row] of rows.entries()) {
      const preview = previews[index];
      const tmdbCheckpoint = matched.checkpoints?.[index];
      if (!preview && !tmdbCheckpoint) continue;
      await tx.update(collectionImportEntries).set(preview
        ? { category: preview.category, preview, tmdbCheckpoint: null }
        : { tmdbCheckpoint })
        .where(and(eq(collectionImportEntries.importId, task.id), eq(collectionImportEntries.position, row.position)));
    }
    await tx.update(collectionImports).set({
      processed, stage: complete ? "ready" : "match", tmdbRequests: task.tmdbRequests + matched.requests,
      errors: task.errors + previews.filter((preview) => preview?.category === "technical_error").length,
    }).where(identity);
  });
  const deferred = [...(matched.deferred?.values() ?? [])].reduce<ProviderRequestDeferredError | undefined>(
    (longest, error) => !longest || error.retryAfterSeconds > longest.retryAfterSeconds ? error : longest,
    undefined,
  );
  if (deferred) throw deferred;
  if (failures.some(isStorageFailure)) throw new JobError("import-storage-unavailable", "Не удалось выполнить пакетное сопоставление.");
  return complete;
}
