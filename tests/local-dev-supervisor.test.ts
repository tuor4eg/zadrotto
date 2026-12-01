import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import type { spawn, ChildProcess } from "node:child_process";
import test from "node:test";
import { startLocalDev } from "../src/dev";

function fixture() {
  const runtime = Object.assign(new EventEmitter(), { execPath: process.execPath, env: process.env, exitCode: undefined as number | undefined });
  const args: string[][] = [];
  const children: Array<EventEmitter & { signals: string[] }> = [];
  const fakeSpawn = (_command: string, values: string[]) => {
    args.push(values);
    const signals: string[] = [];
    const child = Object.assign(new EventEmitter(), { signals, kill(signal: string) { signals.push(signal); return true; } });
    children.push(child);
    return child as unknown as ChildProcess;
  };
  startLocalDev(fakeSpawn as typeof spawn, runtime as unknown as NodeJS.Process, ["--port", "3100"]);
  return { runtime, args, children };
}

test("make dev starts Next development server, scheduler and each worker queue", () => {
  const f = fixture();
  assert.equal(f.children.length, 5);
  assert.match(f.args[0][0], /next\/dist\/bin\/next$/);
  assert.deepEqual(f.args[0].slice(1), ["dev", "--port", "3100"]);
  assert.ok(f.args[1].some(arg => arg.endsWith("/jobs/scheduler.ts")));
  assert.deepEqual(f.args.slice(2).map(args => args.at(-1)), ["critical", "interactive", "background"]);
  assert.match(readFileSync("Makefile", "utf8"), /dev:\n\tnpm run dev:all/);
  f.runtime.emit("SIGINT");
  assert.deepEqual(f.children.map(child => child.signals), Array.from({ length: 5 }, () => ["SIGINT"]));
  for (const child of f.children) child.emit("exit", 0, null);
  assert.equal(f.runtime.exitCode, undefined);
});

test("failed application stops scheduler and all workers", () => {
  const f = fixture();
  f.children[0].emit("exit", 1, null);
  assert.equal(f.runtime.exitCode, 1);
  assert.deepEqual(f.children.slice(1).map(child => child.signals), Array.from({ length: 4 }, () => ["SIGTERM"]));
});
