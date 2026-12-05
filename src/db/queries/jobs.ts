import { COLLECTION_IMPORT_JOB } from "@/lib/collection-import/background-model";
import { JOB_SCHEDULING_POLICY, buildJobRunValues, isJobPriority, isJobQueue, type JobQueue, type JobPriority, type JobRunValuesInput } from "@/lib/jobs/scheduling";
export { buildJobRunValues } from "@/lib/jobs/scheduling";
import { getRetiredJob } from "@/lib/jobs/retired";
import { JobError } from "@/lib/jobs/types";
import { automoderationChecks } from "@/db/schema";
import { reconcileAutomoderationJob, recoverOrphanedAutomoderationChecks } from "./automoderation-recovery";
import { withSnapshotJobGuard, type SnapshotJobGuard } from "./provider-snapshots";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";

import { db } from "@/db";
import { jobRuns, jobs, adminExports, adminActivityLogs, levelSettings } from "@/db/schema";
import {
  calculateJobRetryDelaySeconds,
  AD_HOC_JOB_HISTORY_RETENTION_DAYS,
  type JobRunStatus,
} from "@/lib/jobs/model";

export type JobRunPolicy = {
  maxAttempts: number;
  retryBaseSeconds: number;
  retryMaxSeconds: number;
  timeoutSeconds: number;
};

export type CreateJobRunInput = JobRunValuesInput;

export async function createJobRun(input: CreateJobRunInput, now = new Date(), executor: Pick<typeof db, "insert"> = db) {
  const [run] = await executor.insert(jobRuns).values(buildJobRunValues(input, now)).returning();
  return run;
}

export async function getJobById(id: number) {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  return job ?? null;
}

export async function getJobByCode(code: string) {
  const [job] = await db.select().from(jobs).where(eq(jobs.code, code)).limit(1);
  return job ?? null;
}

export async function getJobRunById(id: number) {
  const [run] = await db.select().from(jobRuns).where(eq(jobRuns.id, id)).limit(1);
  return run ?? null;
}

export async function createPeriodicJob(input: {
  code: string;
  cronExpression: string;
  enabled: boolean;
  historyRetentionDays: number;
  nextRunAt: Date;
  payload: Record<string, unknown>;
  options: Record<string, unknown>;
  policy: JobRunPolicy;
  type: string;
}) {
  const [job] = await db.insert(jobs).values({
    code: input.code,
    cronExpression: input.cronExpression,
    enabled: input.enabled,
    historyRetentionDays: input.historyRetentionDays,
    maxAttempts: input.policy.maxAttempts,
    nextRunAt: input.nextRunAt,
    payload: input.payload,
    options: input.options,
    retryBaseSeconds: input.policy.retryBaseSeconds,
    retryMaxSeconds: input.policy.retryMaxSeconds,
    timeoutSeconds: input.policy.timeoutSeconds,
    type: input.type,
  }).returning();
  return job;
}

export async function updatePeriodicJob(input: {
  code: string;
  cronExpression: string;
  enabled: boolean;
  id: number;
  historyRetentionDays: number;
  nextRunAt: Date;
  payload: Record<string, unknown>;
  options: Record<string, unknown>;
  policy: JobRunPolicy;
  type: string;
}) {
  const [job] = await db.update(jobs).set({
    code: input.code,
    cronExpression: input.cronExpression,
    enabled: input.enabled,
    historyRetentionDays: input.historyRetentionDays,
    maxAttempts: input.policy.maxAttempts,
    nextRunAt: input.nextRunAt,
    payload: input.payload,
    options: input.options,
    retryBaseSeconds: input.policy.retryBaseSeconds,
    retryMaxSeconds: input.policy.retryMaxSeconds,
    timeoutSeconds: input.policy.timeoutSeconds,
    type: input.type,
    updatedAt: new Date(),
  }).where(eq(jobs.id, input.id)).returning();
  return job ?? null;
}

export async function setPeriodicJobEnabled(id: number, enabled: boolean) {
  const [job] = await db.update(jobs).set({ enabled, updatedAt: new Date() })
    .where(eq(jobs.id, id)).returning();
  return job ?? null;
}

export async function deletePeriodicJob(id: number, adminId: number) {
  return db.transaction(async tx => {
    // Serialize with the scheduler's claim: existing runs survive via ON DELETE SET NULL.
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, id)).for("update");
    if (!job) return null;
    await tx.delete(jobs).where(eq(jobs.id, job.id));
    await tx.insert(adminActivityLogs).values({
      action: "job.deleted", actorType: "admin", adminUserId: adminId,
      entityType: "job", entityId: job.id, entityLabel: job.code,
      status: "success", severity: "info", message: "Расписание фоновой задачи удалено. История запусков сохранена.",
      metadata: { type: job.type },
    });
    return job;
  });
}

function automoderationCheckId(run: { type: string; payload: Record<string, unknown> }) {
  const id = run.payload.checkId;
  return run.type === "moderation.auto-check" && typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

async function cancelRun(id: number, now: Date, allowRunning: boolean) {
  return db.transaction(async tx => {
    const [run] = await tx.update(jobRuns).set({ cancelledAt: now, finishedAt: now, status: "cancelled", updatedAt: now,
      lockToken: null, lockExpiresAt: null, lockedAt: null, lockedBy: null })
      .where(and(eq(jobRuns.id, id), allowRunning
        ? inArray(jobRuns.status, ["queued", "running"])
        : eq(jobRuns.status, "queued"))).returning();
    if (run?.type === "admin.export-generate" && typeof run.payload.exportId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(run.payload.exportId)) {
      await tx.update(adminExports).set({ status: "failed", errorMessage: "Формирование экспорта остановлено администратором.", finishedAt: now, updatedAt: now })
        .where(and(eq(adminExports.id, run.payload.exportId), inArray(adminExports.status, ["queued", "running"])));
    }
    if (run?.type === "reputation.initialize" && run.source === "manual" && run.createdByAdminId !== null && run.payload.initializationRequested === true) {
      await tx.update(levelSettings).set({ status: "disabled", updatedAt: now }).where(and(eq(levelSettings.id, 1), eq(levelSettings.status, "initializing")));
    }
    const checkId = run && automoderationCheckId(run);
    if (checkId) await reconcileAutomoderationJob(tx, {checkId, retry: false});
    return run ?? null;
  });
}

/** Existing callers retain queued-only cancellation. */
export function cancelQueuedJobRun(id: number, now = new Date()) {
  return cancelRun(id, now, false);
}

/** Revoke ownership atomically; workers abort cooperatively and guarded writes cannot commit. */
export function cancelJobRun(id: number, now = new Date()) {
  return cancelRun(id, now, true);
}

/** Remove a snapshot run's pause without replacing its checkpoint or touching a worker's lease. */
export async function resumeProviderSnapshotRunNow(id: number, now = new Date()) {
  const [run] = await db.update(jobRuns).set({
    availableAt: now,
    errorCode: null,
    errorMessage: null,
    updatedAt: now,
  }).where(and(
    eq(jobRuns.id, id),
    eq(jobRuns.type, "provider.snapshots"),
    eq(jobRuns.status, "queued"),
    gt(jobRuns.availableAt, now),
  )).returning({ id: jobRuns.id, type: jobRuns.type });
  return run ?? null;
}

export async function isJobRunLeaseCurrent(input: {id: number; lockToken: string}) {
  const [run] = await db.select({id:jobRuns.id}).from(jobRuns).where(and(eq(jobRuns.id,input.id),
    eq(jobRuns.status,"running"),eq(jobRuns.lockToken,input.lockToken),sql`${jobRuns.lockExpiresAt} > clock_timestamp()`)).limit(1);
  return Boolean(run);
}

export async function retryFailedJobRun(id: number, createdByAdminId: number | null, now = new Date()) {
  return db.transaction(async (tx) => {
    const [source] = await tx.select().from(jobRuns)
      .where(and(eq(jobRuns.id, id), eq(jobRuns.status, "failed"))).for("update").limit(1);
    if (!source) return null;
    const retired = getRetiredJob(source.type);
    if (retired) throw new JobError("job-type-retired", retired.reason, { retryable: false });
    if (source.type === COLLECTION_IMPORT_JOB) throw new JobError("import-owner-required", "Повторить импорт может его владелец.", { retryable: false });
    if (source.type === "reputation.initialize") throw new JobError("reputation-subject-required", "Повторите инициализацию на странице репутации.", { retryable: false });
    const checkId = automoderationCheckId(source);
    if (checkId) {
      const [check] = await tx.select({status: automoderationChecks.status}).from(automoderationChecks)
        .where(eq(automoderationChecks.id, checkId)).for("update").limit(1);
      if (!check || !["pending", "running"].includes(check.status)) throw new JobError("automoderation-terminal", "Проверка завершена. Повтор не переоткрывает решение автомодерации.", {retryable: false});
    }
    const [run] = await tx.insert(jobRuns).values(buildJobRunValues({
      availableAt: now,
      createdByAdminId,
      jobId: source.jobId,
      maxAttempts: source.maxAttempts,
      payload: source.payload,
      retryBaseSeconds: source.retryBaseSeconds,
      retryMaxSeconds: source.retryMaxSeconds,
      retryOfRunId: source.id,
      scheduledFor: now,
      source: "manual",
      timeoutSeconds: source.timeoutSeconds,
      type: source.type,
      ...(source.queue !== null && source.priority !== null ? { queue: source.queue, priority: source.priority } : {}),
    }, now)).onConflictDoNothing().returning();
    return run;
  });
}

export async function claimDueScheduledJobs(input: {
  getNextRunAt: (expression: string, from: Date) => Date;
  limit: number;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const limit = Math.max(1, Math.min(input.limit, 100));
  return db.transaction(async (tx) => {
    const dueJobs = await tx.select().from(jobs).where(and(eq(jobs.enabled, true), lte(jobs.nextRunAt, now)))
      .orderBy(asc(jobs.nextRunAt), asc(jobs.id)).limit(limit).for("update", { skipLocked: true });
    const runs = [];
    for (const job of dueJobs) {
      if (getRetiredJob(job.type) || !Object.hasOwn(JOB_SCHEDULING_POLICY, job.type)) {
        // A stale deployment/import artifact must not roll back valid schedules in this tick.
        await tx.update(jobs).set({ enabled: false, updatedAt: now }).where(eq(jobs.id, job.id));
        console.warn("jobs scheduler: disabled unsupported schedule", { jobId: job.id, type: job.type });
        continue;
      }
      const [run] = await tx.insert(jobRuns).values(buildJobRunValues({
        availableAt: now,
        jobId: job.id,
        maxAttempts: job.maxAttempts,
        payload: job.payload,
        retryBaseSeconds: job.retryBaseSeconds,
        retryMaxSeconds: job.retryMaxSeconds,
        scheduledFor: job.nextRunAt,
        source: "schedule",
        timeoutSeconds: job.timeoutSeconds,
        type: job.type,
      }, now)).onConflictDoNothing().returning();
      if (run) runs.push(run);
      await tx.update(jobs).set({ nextRunAt: input.getNextRunAt(job.cronExpression, now), updatedAt: now })
        .where(eq(jobs.id, job.id));
    }
    return runs;
  });
}

export async function claimNextJobRun(input: { queue: JobQueue; lockedBy: string; now?: Date }) {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    if (!isJobQueue(input.queue)) throw new Error("INVALID_JOB_QUEUE");
    const eligible = [eq(jobRuns.status, "queued"), eq(jobRuns.queue, input.queue)];
    // Separate bounded probes let both partial indexes serve queue isolation and aging.
    let [candidate] = await tx.select({ id: jobRuns.id }).from(jobRuns)
      .where(and(...eligible, lte(jobRuns.availableAt, new Date(now.getTime() - 30 * 60 * 1000))))
      .orderBy(asc(jobRuns.availableAt), asc(jobRuns.id)).limit(1).for("update", { skipLocked: true });
    for (const priority of [2, 1, 0] as const) {
      if (candidate) break;
      [candidate] = await tx.select({ id: jobRuns.id }).from(jobRuns)
        .where(and(...eligible, eq(jobRuns.priority, priority), lte(jobRuns.availableAt, now)))
        .orderBy(asc(jobRuns.availableAt), asc(jobRuns.id)).limit(1).for("update", { skipLocked: true });
    }
    if (!candidate) return null;
    const [run] = await tx.select().from(jobRuns).where(eq(jobRuns.id, candidate.id)).limit(1);
    if (!run) return null;
    const token = crypto.randomUUID();
    const lockExpiresAt = new Date(now.getTime() + run.timeoutSeconds * 1000);
    const [claimed] = await tx.update(jobRuns).set({
      attempts: run.attempts + 1,
      lockExpiresAt,
      lockToken: token,
      lockedAt: now,
      lockedBy: input.lockedBy,
      startedAt: now,
      status: "running",
      updatedAt: now,
    }).where(and(eq(jobRuns.id, run.id), eq(jobRuns.status, "queued"))).returning();
    return claimed ?? null;
  });
}

export async function recoverExpiredJobRuns(limit = 100, now = new Date()) {
  const safeLimit = Math.max(1, Math.min(limit, 100));
  return db.transaction(async (tx) => {
    const candidates = await tx.select().from(jobRuns)
      .where(and(eq(jobRuns.status, "running"), lte(jobRuns.lockExpiresAt, now)))
      .orderBy(asc(jobRuns.lockExpiresAt), asc(jobRuns.id)).limit(safeLimit).for("update", { skipLocked: true });
    let requeued = 0;
    let failed = 0;
    for (const run of candidates) {
      const exhausted = run.attempts >= run.maxAttempts;
      const retryAt = new Date(now.getTime() + calculateJobRetryDelaySeconds({
        attempts: run.attempts,
        baseSeconds: run.retryBaseSeconds,
        maxSeconds: run.retryMaxSeconds,
      }) * 1000);
      const tokenCondition = run.lockToken
        ? eq(jobRuns.lockToken, run.lockToken)
        : sql`${jobRuns.lockToken} is null`;
      await tx.update(jobRuns).set(exhausted ? {
        errorCode: "lease-expired",
        errorMessage: "Время аренды выполнения истекло.",
        finishedAt: now,
        lockExpiresAt: null,
        lockToken: null,
        lockedAt: null,
        lockedBy: null,
        status: "failed",
        updatedAt: now,
      } : {
        availableAt: retryAt,
        errorCode: "lease-expired",
        errorMessage: "Время аренды выполнения истекло; задача будет повторена.",
        lockExpiresAt: null,
        lockToken: null,
        lockedAt: null,
        lockedBy: null,
        status: "queued",
        updatedAt: now,
      }).where(and(eq(jobRuns.id, run.id), eq(jobRuns.status, "running"), tokenCondition));
      const checkId = automoderationCheckId(run);
      if (checkId) await reconcileAutomoderationJob(tx, {checkId, retry: !exhausted});
      if (exhausted) failed += 1; else requeued += 1;
    }
    await recoverOrphanedAutomoderationChecks(tx, safeLimit);
    return { failed, requeued };
  });
}

export async function finishJobRun(input: {
  errorCode?: string | null;
  errorMessage?: string | null;
  id: number;
  lockToken: string;
  now?: Date;
  status: Extract<JobRunStatus, "succeeded" | "failed">;
}) {
  const now = input.now ?? new Date();
  return db.transaction(async tx => {
  const [run] = await tx.update(jobRuns).set({
    errorCode: input.errorCode ?? null,
    errorMessage: input.errorMessage ?? null,
    finishedAt: now,
    lockExpiresAt: null,
    lockToken: null,
    lockedAt: null,
    lockedBy: null,
    status: input.status,
    updatedAt: now,
  }).where(and(eq(jobRuns.id, input.id), eq(jobRuns.status, "running"), eq(jobRuns.lockToken, input.lockToken), input.status === "succeeded" ? sql`${jobRuns.lockExpiresAt} > clock_timestamp()` : undefined)).returning();
  const checkId = run && automoderationCheckId(run);
  if (checkId && input.status === "failed") await reconcileAutomoderationJob(tx, {checkId, retry: false});
  return run ?? null;
  });
}

export async function requeueJobRun(input: { errorCode: string; errorMessage: string; id: number; lockToken: string; now?: Date }) {
  const now = input.now ?? new Date();
  const [run] = await db.select().from(jobRuns).where(and(eq(jobRuns.id, input.id), eq(jobRuns.status, "running"), eq(jobRuns.lockToken, input.lockToken))).limit(1);
  if (!run) return null;
  const availableAt = new Date(now.getTime() + calculateJobRetryDelaySeconds({ attempts: run.attempts, baseSeconds: run.retryBaseSeconds, maxSeconds: run.retryMaxSeconds }) * 1000);
  const [updated] = await db.update(jobRuns).set({
    availableAt,
    errorCode: input.errorCode,
    errorMessage: input.errorMessage,
    lockExpiresAt: null,
    lockToken: null,
    lockedAt: null,
    lockedBy: null,
    status: "queued",
    updatedAt: now,
  }).where(and(eq(jobRuns.id, input.id), eq(jobRuns.status, "running"), eq(jobRuns.lockToken, input.lockToken))).returning();
  return updated ?? null;
}

export async function deferJobRun(input: { id: number; lockToken: string; delaySeconds: number; errorCode: string; errorMessage: string }) {
  const now = new Date();
  return db.update(jobRuns).set({
    attempts: sql`${jobRuns.attempts} - 1`,
    availableAt: new Date(now.getTime() + input.delaySeconds * 1000),
    errorCode: input.errorCode,
    errorMessage: input.errorMessage,
    lockExpiresAt: null,
    lockToken: null,
    lockedAt: null,
    lockedBy: null,
    status: "queued",
    updatedAt: now,
  }).where(and(eq(jobRuns.id, input.id), eq(jobRuns.status, "running"), eq(jobRuns.lockToken, input.lockToken)));
}

/** Priority changes never revoke a lease or move work between resource pools. */
export async function changeQueuedJobRunPriority(input: { id: number; priority: JobPriority }, now = new Date()) {
  if (!isJobPriority(input.priority)) throw new Error("INVALID_JOB_PRIORITY");
  const [run] = await db.update(jobRuns).set({ priority: input.priority, updatedAt: now })
    .where(and(eq(jobRuns.id, input.id), eq(jobRuns.status, "queued"))).returning();
  return run ?? null;
}

export async function getAdminJobs() {
  return db.select().from(jobs).orderBy(asc(jobs.code));
}

export async function getLatestJobRuns() {
  return db.selectDistinctOn([jobRuns.jobId], {
    attempts: jobRuns.attempts,
    errorMessage: jobRuns.errorMessage,
    finishedAt: jobRuns.finishedAt,
    id: jobRuns.id,
    jobId: jobRuns.jobId,
    scheduledFor: jobRuns.scheduledFor,
    status: jobRuns.status,
  }).from(jobRuns)
    .where(isNotNull(jobRuns.jobId))
    .orderBy(jobRuns.jobId, desc(jobRuns.createdAt), desc(jobRuns.id));
}

export async function getAdminJobRuns(input: {
  queue?: JobQueue | null;
  priority?: JobPriority | null;
  jobId?: number | "adhoc";
  page: number;
  pageSize: number;
  status?: JobRunStatus | null;
  type?: string | null;
}) {
  const conditions = [
    ...(input.queue ? [eq(jobRuns.queue, input.queue)] : []),
    ...(input.priority !== undefined && input.priority !== null ? [eq(jobRuns.priority, input.priority)] : []),
    ...(input.jobId === "adhoc" ? [isNull(jobRuns.jobId)] : input.jobId ? [eq(jobRuns.jobId, input.jobId)] : []),
    ...(input.status ? [eq(jobRuns.status, input.status)] : []),
    ...(input.type ? [eq(jobRuns.type, input.type)] : []),
  ];
  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const pageSize = [25, 50, 100].includes(input.pageSize) ? input.pageSize : 25;
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(jobRuns).where(where);
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.max(1, Math.min(input.page, totalPages));
  const items = await db.select().from(jobRuns).where(where)
    .orderBy(sql`case when ${jobRuns.status} in ('queued','running') then 0 else 1 end`, desc(jobRuns.createdAt), desc(jobRuns.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { items, page, pageSize, totalCount: count, totalPages };
}

export async function cleanupJobRunHistory(now = new Date(), jobGuard?: SnapshotJobGuard) {
  const configuredJobs = await db.select({
    historyRetentionDays: jobs.historyRetentionDays,
    id: jobs.id,
  }).from(jobs);
  const terminalStatuses: JobRunStatus[] = ["succeeded", "failed", "cancelled"];
  let deleted = 0;
  await withSnapshotJobGuard(jobGuard, async (tx) => {
    for (const job of configuredJobs) {
      const cutoff = new Date(now.getTime() - job.historyRetentionDays * 24 * 60 * 60 * 1000);
      const rows = await tx.delete(jobRuns).where(and(
        eq(jobRuns.jobId, job.id),
        inArray(jobRuns.status, terminalStatuses),
        lt(jobRuns.finishedAt, cutoff),
      )).returning({ id: jobRuns.id });
      deleted += rows.length;
    }
    const adHocCutoff = new Date(now.getTime() - AD_HOC_JOB_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const adHocRows = await tx.delete(jobRuns).where(and(
      isNull(jobRuns.jobId),
      inArray(jobRuns.status, terminalStatuses),
      lt(jobRuns.finishedAt, adHocCutoff),
    )).returning({ id: jobRuns.id });
    deleted += adHocRows.length;
  });
  return deleted;
}

/** One backward index probe per registered migration; does not scan all history. */
export function latestJobRunsByTypesQuery(types: string[]) {
  return sql`select latest.id, latest.type, latest.status, latest.scheduled_for as "scheduledFor"
    from unnest(${sql.param(types)}::text[]) requested(type)
    cross join lateral (
      select id,type,status,scheduled_for from job_runs where type=requested.type
      order by created_at desc,id desc limit 1
    ) latest`;
}
type LatestJobRunRow = { id: number; type: string; status: string; scheduledFor: string | Date };
/** Raw SQL bypasses Drizzle's timestamp column decoder. Normalize at the data boundary. */
export function mapLatestJobRun(row: LatestJobRunRow) {
  return { ...row, scheduledFor: row.scheduledFor instanceof Date ? row.scheduledFor : new Date(row.scheduledFor) };
}
export async function getLatestJobRunsByTypes(types: string[]) {
  if (!types.length) return [];
  const rows = await db.execute<LatestJobRunRow>(latestJobRunsByTypesQuery(types));
  return rows.map(mapLatestJobRun);
}
