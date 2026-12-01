export type { JobQueue, JobPriority } from "./scheduling";
import type { JobManualPlacement } from "./catalog";
import type { JobRunSource } from "./model";

export class JobError extends Error {
  code: string;
  retryable: boolean;
  deferSeconds: number | null;

  constructor(code: string, message: string, options?: { retryable?: boolean; cause?: unknown; deferSeconds?: number }) {
    super(message, options);
    this.name = "JobError";
    this.code = code;
    this.retryable = options?.retryable ?? true;
    this.deferSeconds = options?.deferSeconds ?? null;
  }
}

export type JobHandlerContext<TPayload> = {
  lockToken?: string;
  attempt: number;
  jobId: number | null;
  payload: TPayload;
  runId: number;
  signal: AbortSignal;
  source: JobRunSource;
};

export type JobHandlerDefinition<TPayload> = {
  defaultMaxAttempts?: number;
  defaultRetryBaseSeconds?: number;
  defaultRetryMaxSeconds?: number;
  defaultTimeoutSeconds?: number;
  execute: (context: JobHandlerContext<TPayload>) => Promise<void>;
  label: string;
  manualPlacement?: JobManualPlacement;
  parsePayload: (value: unknown) => TPayload;
  schedulable?: boolean;
  type: string;
};

export type AnyJobHandlerDefinition = {
  defaultMaxAttempts?: number;
  defaultRetryBaseSeconds?: number;
  defaultRetryMaxSeconds?: number;
  defaultTimeoutSeconds?: number;
  execute: (context: JobHandlerContext<never>) => Promise<void>;
  label: string;
  manualPlacement?: JobManualPlacement;
  parsePayload: (value: unknown) => unknown;
  schedulable?: boolean;
  type: string;
};
