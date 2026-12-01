import "dotenv/config";

import { configureRuntimeRole } from "@/lib/services/runtime-profile";
import { JOB_SCHEDULER_BATCH_SIZE, JOB_SCHEDULER_POLL_MS } from "./runtime";

configureRuntimeRole("scheduler");

let stopping = false;
const shutdownController = new AbortController();
function stop() {
  stopping = true;
  shutdownController.abort();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

function wait(ms: number) {
  if (stopping) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      shutdownController.signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    shutdownController.signal.addEventListener("abort", finish, { once: true });
  });
}

async function main() {
  const { runSchedulerTick } = await import("@/lib/jobs/scheduler");
  while (!stopping) {
    try {
      const runs = await runSchedulerTick({ limit: JOB_SCHEDULER_BATCH_SIZE });
      if (runs.length) console.log(`jobs scheduler: queued ${runs.length} run(s)`);
    } catch (error) {
      console.error("jobs scheduler: tick failed", error);
    }
    await wait(JOB_SCHEDULER_POLL_MS);
  }
}

void main().catch((error) => {
  console.error("jobs scheduler: fatal error", error);
  process.exitCode = 1;
}).finally(async () => {
  const { getDbClient } = await import("@/db");
  await getDbClient().end({ timeout: 5 }).catch(() => undefined);
});
