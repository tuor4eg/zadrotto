import { DEFAULT_KINOPOISK_REQUEST_TIMEOUT_SECONDS, isKinopoiskRequestTimeoutSeconds } from "@/lib/collection-import/settings";
import { cache } from "react";
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminActivityLogs, collectionImportEntries, collectionImports, collectionImportSettings, jobRuns, ratings } from "@/db/schema";
import type { DbTransaction } from "@/db/transaction";
import { COLLECTION_IMPORT_JOB, COLLECTION_PAGE_SIZE, COLLECTION_RETENTION_MS, RESULT_CATEGORIES, publicEntry, publicJobError, publicPreview, publicProviderWaitReason, type ResultCategory } from "@/lib/collection-import/background-model";
import { candidateKey, selectImportCandidates, type ImportConfirmation } from "@/lib/collection-import/confirmation";
import { buildJobRunValues } from "@/lib/jobs/scheduling";

const visibleAt = (now: Date) => or(isNull(jobRuns.finishedAt), gt(jobRuns.finishedAt, new Date(now.getTime() - COLLECTION_RETENTION_MS)));

const summaryFields = {
  id: collectionImports.id, profileId: collectionImports.profileId, stage: collectionImports.stage,
  total: collectionImports.total, downloaded: collectionImports.downloaded, processed: collectionImports.processed,
  errors: collectionImports.errors,
  applyTotal: collectionImports.applyTotal, applied: collectionImports.applied, skipped: collectionImports.skipped, applyErrors: collectionImports.applyErrors,
  createdAt: collectionImports.createdAt, status: jobRuns.status, finishedAt: jobRuns.finishedAt, errorCode: jobRuns.errorCode, availableAt: jobRuns.availableAt,
};

function summaries(tx: typeof db | DbTransaction, authorId: number, now: Date, id?: string) {
  return tx.select(summaryFields).from(collectionImports).innerJoin(jobRuns, eq(collectionImports.runId, jobRuns.id))
    .where(and(eq(collectionImports.authorId, authorId), visibleAt(now), id ? eq(collectionImports.id, id) : undefined));
}

function publicSummary(row: Awaited<ReturnType<typeof summaries>>[number]) {
  const { errorCode, availableAt, ...summary } = row;
  const waitReason = row.status === "queued" ? publicProviderWaitReason(errorCode) : null;
  return { ...summary,
    waitReason, nextAttemptAt: waitReason ? availableAt.toISOString() : null,
    expiresAt: row.finishedAt ? new Date(row.finishedAt.getTime() + COLLECTION_RETENTION_MS) : null,
    errorCode: row.status === "failed" ? publicJobError(errorCode) : null };
}

export const isCollectionImportEnabled = cache(async () => {
  const [settings] = await db.select({ enabled: collectionImportSettings.enabled })
    .from(collectionImportSettings).where(eq(collectionImportSettings.id, 1));
  return settings?.enabled === true;
});

export async function listCollectionImports(authorId: number, offset: number, now = new Date()) {
  const rows = await summaries(db, authorId, now).orderBy(desc(collectionImports.createdAt), desc(collectionImports.id))
    .limit(COLLECTION_PAGE_SIZE + 1).offset(offset);
  return { imports: rows.slice(0, COLLECTION_PAGE_SIZE).map(publicSummary), hasMore: rows.length > COLLECTION_PAGE_SIZE };
}

export async function getCollectionImport(authorId: number, id: string, now = new Date()) {
  const [row] = await summaries(db, authorId, now, id).limit(1);
  if (!row) return null;
  const counts = ["ready", "applying", "applied"].includes(row.stage)
    ? await db.select({ category: collectionImportEntries.category, count: sql<number>`count(*)::int` })
      .from(collectionImportEntries).where(eq(collectionImportEntries.importId, id)).groupBy(collectionImportEntries.category)
    : [];
  return { ...publicSummary(row), counts: Object.fromEntries(RESULT_CATEGORIES.map(
    (category) => [category, counts.find((value) => value.category === category)?.count ?? 0],
  )) as Record<ResultCategory, number> };
}

export async function getCollectionImportResults(authorId: number, id: string, offset: number, category?: ResultCategory, now = new Date()) {
  return db.transaction(async (tx) => {
    const [row] = await summaries(tx, authorId, now, id).limit(1);
    if (!row) return { kind: "not_found" } as const;
    if (!["ready", "applying", "applied"].includes(row.stage)) return { kind: "not_ready" } as const;
    const entries = await tx.select({ position: collectionImportEntries.position, entry: collectionImportEntries.entry, preview: collectionImportEntries.preview, selectedCandidate: collectionImportEntries.selectedCandidate, applyStatus: collectionImportEntries.applyStatus, applyError: collectionImportEntries.applyError })
      .from(collectionImportEntries)
      .where(and(eq(collectionImportEntries.importId, id), category ? eq(collectionImportEntries.category, category) : undefined))
      .orderBy(collectionImportEntries.position).limit(COLLECTION_PAGE_SIZE + 1).offset(offset);
    const previews = entries.slice(0, COLLECTION_PAGE_SIZE).map(({ position, entry, preview, selectedCandidate, applyStatus, applyError }) => {
      if (!preview) throw new Error("Missing collection import preview");
      return { position, entry: publicEntry(entry), ...publicPreview(preview), applyStatus, applyError, confirmed: row.stage !== "ready", selectedCandidateKey: selectedCandidate ? candidateKey(selectedCandidate) : null };
    });
    const mediaIds = [...new Set(previews.flatMap(({ candidates }) =>
      candidates.flatMap(({ mediaItemId }) => mediaItemId === undefined ? [] : [mediaItemId])))];
    const currentRatings = mediaIds.length ? await tx.select({ id: ratings.mediaItemId, score: ratings.score })
      .from(ratings).where(and(eq(ratings.authorId, authorId), isNull(ratings.partId), inArray(ratings.mediaItemId, mediaIds))) : [];
    const byId = new Map(currentRatings.map(({ id, score }) => [id, score]));
    return { kind: "ok", hasMore: entries.length > COLLECTION_PAGE_SIZE, results: previews.map((preview) => ({
      ...preview,
      candidates: preview.candidates.map((candidate) => ({
        ...candidate, personalScore: candidate.mediaItemId === undefined ? null : byId.get(candidate.mediaItemId) ?? null,
      })),
    })) } as const;
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function startCollectionImport(authorId: number, source: { profileId: string } | { retryId: string }, now = new Date()) {
  return db.transaction(async (tx) => {
    let profileId: string;
    if ("retryId" in source) {
      const [old] = await summaries(tx, authorId, now, source.retryId).limit(1).for("update", { of: jobRuns });
      if (!old) return { kind: "not_found" } as const;
      if (old.status !== "failed") return { kind: "not_retryable" } as const;
      if (old.stage === "applying") {
        const [setting] = await tx.select().from(collectionImportSettings).where(eq(collectionImportSettings.id, 1)).for("share");
        if (!setting?.enabled) return { kind: "disabled" } as const;
        const [run] = await tx.insert(jobRuns).values(buildJobRunValues({
          type: COLLECTION_IMPORT_JOB, source: "event", payload: { importId: old.id, authorId },
          maxAttempts: 3, retryBaseSeconds: 30, retryMaxSeconds: 300, timeoutSeconds: 300,
        }, now)).onConflictDoNothing().returning({ id: jobRuns.id });
        if (!run) return { kind: "active_import" } as const;
        await tx.update(collectionImports).set({ runId: run.id }).where(eq(collectionImports.id, old.id));
        return { kind: "ok", id: old.id } as const;
      }
      profileId = old.profileId;
    } else {
      profileId = source.profileId;
    }
    const [setting] = await tx.select().from(collectionImportSettings).where(eq(collectionImportSettings.id, 1)).for("share");
    if (!setting?.enabled) return { kind: "disabled" } as const;

    const id = crypto.randomUUID();
    const [run] = await tx.insert(jobRuns).values(buildJobRunValues({
      type: COLLECTION_IMPORT_JOB, source: "event", payload: { importId: id, authorId },
      maxAttempts: 3, retryBaseSeconds: 30, retryMaxSeconds: 300, timeoutSeconds: 300,
    }, now)).onConflictDoNothing().returning({ id: jobRuns.id });
    if (!run) return { kind: "active_import" } as const;
    await tx.insert(collectionImports).values({ id, authorId, profileId, runId: run.id });
    return { kind: "ok", id } as const;
  });
}

export async function cancelCollectionImport(authorId: number, id: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const [job] = await tx.select({ runId: jobRuns.id, status: jobRuns.status })
      .from(collectionImports).innerJoin(jobRuns, eq(collectionImports.runId, jobRuns.id))
      .where(and(eq(collectionImports.authorId, authorId), eq(collectionImports.id, id), visibleAt(now)))
      .for("update", { of: jobRuns });
    if (!job) return "not_found";
    if (job.status === "cancelled") return "ok";
    if (job.status !== "queued" && job.status !== "running") return "not_active";
    await tx.update(jobRuns).set({
      status: "cancelled", finishedAt: now, cancelledAt: now, updatedAt: now,
      lockToken: null, lockExpiresAt: null, lockedAt: null, lockedBy: null,
    }).where(eq(jobRuns.id, job.runId));
    return "ok";
  });
}

export async function getCollectionImportSettings() {
  const [settings] = await db.select().from(collectionImportSettings).where(eq(collectionImportSettings.id, 1));
  return settings ?? { id: 1, enabled: false, kinopoiskRequestTimeoutSeconds: DEFAULT_KINOPOISK_REQUEST_TIMEOUT_SECONDS };
}

export async function setCollectionImportEnabled(adminId: number, enabled: boolean) {
  return updateCollectionImportSettings(adminId, { enabled });
}

export async function updateCollectionImportSettings(adminId: number, settings: { enabled: boolean; kinopoiskRequestTimeoutSeconds?: number }) {
  if (settings.kinopoiskRequestTimeoutSeconds !== undefined && !isKinopoiskRequestTimeoutSeconds(settings.kinopoiskRequestTimeoutSeconds)) {
    throw new Error("invalid-setting");
  }
  await db.transaction(async (tx) => {
    const [previous] = await tx.select().from(collectionImportSettings).where(eq(collectionImportSettings.id, 1)).for("update");
    const next = { enabled: settings.enabled, kinopoiskRequestTimeoutSeconds: settings.kinopoiskRequestTimeoutSeconds
      ?? previous?.kinopoiskRequestTimeoutSeconds ?? DEFAULT_KINOPOISK_REQUEST_TIMEOUT_SECONDS };
    if (previous?.enabled === next.enabled && previous.kinopoiskRequestTimeoutSeconds === next.kinopoiskRequestTimeoutSeconds) return;
    await tx.insert(collectionImportSettings).values({ id: 1, ...next })
      .onConflictDoUpdate({ target: collectionImportSettings.id, set: next });
    await tx.insert(adminActivityLogs).values({
      actorType: "admin", adminUserId: adminId, action: "collection-import.settings",
      entityType: "collection-import-settings", entityId: 1, status: "success",
      message: "Настройки импорта коллекций изменены.",
      metadata: { ...next },
    });
  });
}

export async function cleanupCollectionImports(tx: DbTransaction, now: Date) {
  const cutoff = new Date(now.getTime() - COLLECTION_RETENTION_MS);
  await tx.delete(collectionImports).where(inArray(collectionImports.runId,
    tx.select({ id: jobRuns.id }).from(jobRuns).where(and(eq(jobRuns.type, COLLECTION_IMPORT_JOB), inArray(jobRuns.status, ["succeeded", "failed", "cancelled"]), lt(jobRuns.finishedAt, cutoff)))));
}

export async function confirmCollectionImport(authorId: number, id: string, input: ImportConfirmation, now = new Date()) {
  return db.transaction(async tx => {
    const [old] = await summaries(tx, authorId, now, id).limit(1).for("update", { of: jobRuns });
    if (!old) return { kind: "not_found" } as const;
    if (old.stage === "applying" || old.stage === "applied") return { kind: "ok", id } as const;
    if (old.stage !== "ready" || old.status !== "succeeded") return { kind: "not_ready" } as const;
    const [setting] = await tx.select().from(collectionImportSettings).where(eq(collectionImportSettings.id, 1)).for("share");
    if (!setting?.enabled) return { kind: "disabled" } as const;
    const rows = await tx.select({ position: collectionImportEntries.position, preview: collectionImportEntries.preview })
      .from(collectionImportEntries).where(eq(collectionImportEntries.importId, id));
    const selected = selectImportCandidates(rows, input);
    if (!selected) return { kind: "invalid_choices" } as const;
    const [run] = await tx.insert(jobRuns).values(buildJobRunValues({
      type: COLLECTION_IMPORT_JOB, source: "event", payload: { importId: id, authorId },
      maxAttempts: 3, retryBaseSeconds: 30, retryMaxSeconds: 300, timeoutSeconds: 300,
    }, now)).onConflictDoNothing().returning({ id: jobRuns.id });
    if (!run) return { kind: "active_import" } as const;
    await tx.execute(sql`
      update ${collectionImportEntries} e set selected_candidate = choices.candidate
      from jsonb_to_recordset(${JSON.stringify(selected)}::jsonb) as choices(position integer, candidate jsonb)
      where e.import_id = ${id}::uuid and e.position = choices.position
    `);
    await tx.update(collectionImports).set({ runId: run.id, stage: "applying", applyTotal: selected.filter(row => row.candidate).length,
      transferRatings: input.transferRatings, overwriteRatings: input.overwriteRatings }).where(eq(collectionImports.id, id));
    return { kind: "ok", id } as const;
  });
}
