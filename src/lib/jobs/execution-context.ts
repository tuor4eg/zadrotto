import { AsyncLocalStorage } from "node:async_hooks";
import type { JobPriority, JobQueue } from "./scheduling";

export type JobExecutionContext = { type: string; runId?: number; queue: JobQueue; priority: JobPriority };
const executionContext = new AsyncLocalStorage<JobExecutionContext>();
export function getJobExecutionContext() { return executionContext.getStore(); }
export function withJobExecutionContext<T>(context: JobExecutionContext, work: () => T): T {
  return executionContext.run(context, work);
}
