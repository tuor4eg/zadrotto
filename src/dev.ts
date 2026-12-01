import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { getWorkerProcesses, superviseProcesses } from "./jobs/workers";

const require = createRequire(import.meta.url);

export function startLocalDev(spawnProcess: typeof spawn = spawn, runtime = process, args: string[] = []) {
  return superviseProcesses([
    { name: "app", args: [require.resolve("next/dist/bin/next"), "dev", ...args] },
    { name: "scheduler", args: ["--conditions=react-server", "--max-old-space-size=128", "--import", "tsx", fileURLToPath(new URL("./jobs/scheduler.ts", import.meta.url))] },
    ...getWorkerProcesses(),
  ], spawnProcess, runtime);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) startLocalDev(spawn, process, process.argv.slice(2));
