import "dotenv/config";

import { configureRuntimeRole, parseWorkerQueue } from "@/lib/services/runtime-profile";
import { JOB_RECOVERY_POLL_MS, JOB_WORKER_POLL_MS } from "./runtime";

const queue = parseWorkerQueue(process.argv.slice(2));
configureRuntimeRole(queue);

let stopping = false;
const shutdownController = new AbortController();
const lockedBy = `${process.env.HOSTNAME ?? "jobs-worker"}:${process.pid}`;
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

async function runClaimLoop() {
  const [{ claimNextJobRun }, { jobHandlerRegistry }, { executeClaimedJobRun }] = await Promise.all([
    import("@/db/queries/jobs"), import("@/lib/jobs/handlers"), import("@/lib/jobs/worker"),
  ]);
  while (!stopping) {
    try {
      const run = await claimNextJobRun({ queue, lockedBy });
      if (run) await executeClaimedJobRun({ getHandler: (type) => jobHandlerRegistry.get(type), run, signal: shutdownController.signal });
    } catch (error) {
      console.error("jobs worker: iteration failed", error);
    }
    await wait(JOB_WORKER_POLL_MS);
  }
}

async function runRecoveryLoop() {
  const { recoverExpiredJobRuns } = await import("@/db/queries/jobs");
  while (!stopping) {
    try {
      await recoverExpiredJobRuns();
    } catch (error) {
      console.error("jobs worker: recovery tick failed", error);
    }
    await wait(JOB_RECOVERY_POLL_MS);
  }
}

async function main() {
  const [{ getDbClient }, { closeRedisClient }, { closeMusicBrainzClient }] = await Promise.all([
    import("@/db"), import("@/lib/services/redis"), import("@/lib/providers/musicbrainz"),
  ]);
  try {
    await Promise.all([runClaimLoop(), ...(queue === "critical" ? [runRecoveryLoop()] : [])]);
  } finally {
    await Promise.all([
      closeRedisClient().catch(() => undefined),
      closeMusicBrainzClient().catch(() => undefined),
      getDbClient().end({ timeout: 5 }).catch(() => undefined),
    ]);
  }
}

void main().catch((error) => {
  console.error("jobs worker: fatal error", error);
  process.exitCode = 1;
});
