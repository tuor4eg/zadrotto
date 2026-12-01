import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { JOB_QUEUES } from "@/lib/jobs/scheduling";

export type ManagedProcess = { name: string; args: string[] };

/** Signal forwarding and fail-fast shutdown shared by manual entrypoints. */
export function superviseProcesses(commands: readonly ManagedProcess[], spawnProcess: typeof spawn = spawn, runtime = process) {
  const children = new Set<ChildProcess>();
  let stopping = false;
  const stop = (signal: NodeJS.Signals = "SIGTERM") => {
    if (stopping) return;
    stopping = true;
    for (const child of children) child.kill(signal);
  };
  runtime.on("SIGINT", () => stop("SIGINT"));
  runtime.on("SIGTERM", () => stop("SIGTERM"));

  for (const command of commands) {
    const child = spawnProcess(runtime.execPath, command.args, { env: runtime.env, stdio: "inherit" });
    children.add(child);
    child.once("error", () => {
      children.delete(child);
      console.error(`Не удалось запустить процесс ${command.name}.`);
      runtime.exitCode = 1;
      stop();
    });
    child.once("exit", (code, signal) => {
      children.delete(child);
      if (!stopping) {
        console.error(`Процесс ${command.name} завершился (${signal ?? code ?? "unknown"}). Останавливаю остальные.`);
        runtime.exitCode = code && code > 0 ? code : 1;
        stop();
      }
    });
  }
  return { stop };
}

export function getWorkerProcesses(): ManagedProcess[] {
  return JOB_QUEUES.map(queue => ({ name: `worker:${queue}`, args: [
    "--conditions=react-server", `--max-old-space-size=${queue === "critical" ? 128 : 256}`,
    "--import", "tsx", fileURLToPath(new URL("./worker.ts", import.meta.url)), "--queue", queue,
  ] }));
}

/** Manual workers only; Compose keeps one service per queue. */
export function startJobWorkers(spawnProcess: typeof spawn = spawn, runtime = process) {
  return superviseProcesses(getWorkerProcesses(), spawnProcess, runtime);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) startJobWorkers();
