import { ProviderRequestDeferredError } from "@/lib/covers/provider-request-budget";
import { withJobExecutionContext } from "./execution-context";
import { isJobQueue, isJobPriority } from "./scheduling";
import { deferJobRun, finishJobRun, requeueJobRun, isJobRunLeaseCurrent } from "@/db/queries/jobs";
import { sanitizeJobError } from "./model";
import { JobError, type AnyJobHandlerDefinition } from "./types";

export async function executeClaimedJobRun(input: {
  signal?: AbortSignal;
  getHandler: (type: string) => AnyJobHandlerDefinition;
  operations?: {
    finish: typeof finishJobRun;
    requeue: typeof requeueJobRun;
    defer?: typeof deferJobRun;
    isCurrent?: typeof isJobRunLeaseCurrent;
  };
  run: NonNullable<Awaited<ReturnType<typeof import("@/db/queries/jobs").claimNextJobRun>>>;
}) {
  const { run } = input;
  const operations = input.operations ?? { finish: finishJobRun, requeue: requeueJobRun, defer: deferJobRun };
  if (!run.lockToken) return;
  const controller = new AbortController();
  const signal = input.signal ? AbortSignal.any([controller.signal, input.signal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), run.timeoutSeconds * 1000);
  let ownershipTimer: ReturnType<typeof setInterval> | undefined;
  let checkingOwnership = false;
  const checkOwnership = async () => {
    if (checkingOwnership || controller.signal.aborted) return;
    checkingOwnership = true;
    try {
      if (!await (input.operations?.isCurrent ?? isJobRunLeaseCurrent)({id:run.id,lockToken:run.lockToken!})) {
        controller.abort(new JobError("lease-lost", "Запуск остановлен или больше не принадлежит этому worker.", {retryable:false}));
      }
    } catch {
      controller.abort(new JobError("lease-check-unavailable", "Не удалось проверить владение запуском."));
    } finally { checkingOwnership = false; }
  };
  try {
    await checkOwnership();
    signal.throwIfAborted();
    ownershipTimer = setInterval(() => { void checkOwnership(); }, 1000);
    const handler = input.getHandler(run.type);
    let payload: unknown;
    try {
      payload = handler.parsePayload(run.payload);
    } catch {
      throw new JobError("invalid-payload", "Параметры задачи не прошли проверку.", { retryable: false });
    }
    if (!isJobQueue(run.queue) || !isJobPriority(run.priority)) throw new JobError("invalid-scheduling", "У запуска не задана очередь.", { retryable: false });
    await withJobExecutionContext({ type: run.type, runId: run.id, queue: run.queue, priority: run.priority }, () => handler.execute({ lockToken: run.lockToken, attempt: run.attempts, jobId: run.jobId, payload, runId: run.id, signal, source: run.source as import("./model").JobRunSource } as never));
    if (input.signal?.aborted) throw new JobError("interrupted", "Задача прервана при остановке worker.");
    if (controller.signal.reason instanceof JobError) throw controller.signal.reason;
    if (controller.signal.aborted) {
      throw new JobError("timeout", "Превышено время выполнения задачи.");
    }
    await operations.finish({ id: run.id, lockToken: run.lockToken, status: "succeeded" });
  } catch (error) {
    const normalized = controller.signal.reason instanceof JobError
      ? controller.signal.reason
      : error instanceof JobError
        ? error
      : input.signal?.aborted
        ? new JobError("interrupted", "Задача прервана при остановке worker.")
      : controller.signal.aborted
        ? new JobError("timeout", "Превышено время выполнения задачи.")
        : error instanceof ProviderRequestDeferredError
        ? new JobError(error.code, providerDeferralMessage(error.code), { deferSeconds: error.retryAfterSeconds })
        : new JobError("execution-failed", "Не удалось выполнить задачу.");
    // Another owner or the administrator now controls this run. Do not finish,
    // retry or defer it on behalf of the stale worker.
    if (normalized.code === "lease-lost") return;
    if (!(error instanceof JobError || error instanceof ProviderRequestDeferredError) && !(controller.signal.reason instanceof JobError)) {
      const errorName = error instanceof Error ? error.name : typeof error;
      console.error(`jobs worker: run ${run.id} failed with unexpected ${errorName}`);
    }
    if (normalized.deferSeconds !== null) {
      await (operations.defer ?? deferJobRun)({
        id: run.id,
        lockToken: run.lockToken,
        delaySeconds: normalized.deferSeconds,
        errorCode: normalized.code,
        errorMessage: sanitizeJobError(normalized),
      });
    } else if (normalized.retryable && run.attempts < run.maxAttempts) {
      await operations.requeue({ errorCode: normalized.code, errorMessage: sanitizeJobError(normalized), id: run.id, lockToken: run.lockToken });
    } else {
      await operations.finish({ errorCode: normalized.code, errorMessage: sanitizeJobError(normalized), id: run.id, lockToken: run.lockToken, status: "failed" });
    }
  } finally {
    clearTimeout(timer);
    if (ownershipTimer) clearInterval(ownershipTimer);
  }
}

function providerDeferralMessage(code: ProviderRequestDeferredError["code"]) {
  switch (code) {
    case "provider-daily-limit": return "Суточная квота провайдера исчерпана. Ожидание следующих суток UTC.";
    case "provider-interactive-priority": return "Фон уступает провайдера пользовательским запросам.";
    case "provider-rate-limit": return "Ожидание снятия ограничения частоты запросов провайдера (включая Retry-After).";
    case "provider-background-paused": return "Фоновые запросы к провайдеру приостановлены в настройках лимитов.";
    case "rate-limit-unavailable": return "Проверка лимитов провайдера недоступна. Ожидание восстановления Redis.";
  }
}
