import { isJobQueue, type JobQueue } from "@/lib/jobs/scheduling";

/** Per-process budgets. Set a job role before importing its handler registry. */
export const RUNTIME_PROFILES = {
  app: { mainDatabaseConnections: 3, musicBrainzConnections: 2 },
  scheduler: { mainDatabaseConnections: 1, musicBrainzConnections: 0 },
  critical: { mainDatabaseConnections: 2, musicBrainzConnections: 0 },
  interactive: { mainDatabaseConnections: 2, musicBrainzConnections: 1 },
  background: { mainDatabaseConnections: 2, musicBrainzConnections: 1 },
} as const;
export type RuntimeRole = keyof typeof RUNTIME_PROFILES;
let role: RuntimeRole = "app";
let locked = false;

export function configureRuntimeRole(next: RuntimeRole) {
  if (locked && next !== role) throw new Error("RUNTIME_ROLE_ALREADY_IN_USE");
  role = next;
}

export function getRuntimeProfile() {
  locked = true;
  return RUNTIME_PROFILES[role];
}

export function parseWorkerQueue(args: readonly string[]): JobQueue {
  if (args.length !== 2 || args[0] !== "--queue" || !isJobQueue(args[1])) {
    throw new Error("Worker requires --queue critical|interactive|background");
  }
  return args[1];
}
