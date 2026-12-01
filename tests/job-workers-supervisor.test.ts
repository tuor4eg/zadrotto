import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import type { spawn, ChildProcess } from "node:child_process";
import { startJobWorkers } from "../src/jobs/workers";

function fixture() {
  const runtime = Object.assign(new EventEmitter(), { execPath: process.execPath, env: { ...process.env }, exitCode: undefined as number | undefined });
  const children: Array<EventEmitter & { signals: string[]; kill: (signal: string) => boolean }> = [];
  const args: string[][] = [];
  const fakeSpawn = (_command: string, values: string[]) => {
    args.push(values);
    const signals: string[] = [];
    const child = Object.assign(new EventEmitter(), { signals, kill(signal: string) { signals.push(signal); return true; } });
    children.push(child);
    return child as unknown as ChildProcess;
  };
  startJobWorkers(fakeSpawn as typeof spawn, runtime as unknown as NodeJS.Process);
  return { runtime, children, args };
}

test("manual command starts each queue with its heap budget and forwards graceful termination", () => {
  const f = fixture();
  assert.deepEqual(f.args.map(args => args.at(-1)), ["critical", "interactive", "background"]);
  assert.deepEqual(f.args.map(args => args[1]), ["--max-old-space-size=128", "--max-old-space-size=256", "--max-old-space-size=256"]);
  f.runtime.emit("SIGINT");
  f.runtime.emit("SIGTERM");
  assert.deepEqual(f.children.map(child => child.signals), [["SIGINT"], ["SIGINT"], ["SIGINT"]]);
  for (const child of f.children) child.emit("exit", 0, null);
  assert.equal(f.runtime.exitCode, undefined);
});

test("unexpected worker exit stops siblings and returns a failing status", () => {
  const f = fixture();
  f.children[1].emit("exit", 2, null);
  assert.equal(f.runtime.exitCode, 2);
  assert.deepEqual(f.children.map(child => child.signals), [["SIGTERM"], [], ["SIGTERM"]]);
  f.children[0].emit("exit", 0, null);
  f.children[2].emit("exit", 0, null);
  assert.equal(f.runtime.exitCode, 2);
});

test("spawn failure terminates workers already started", () => {
  const f = fixture();
  f.children[0].emit("error", new Error("spawn failed"));
  assert.equal(f.runtime.exitCode, 1);
  assert.deepEqual(f.children.map(child => child.signals), [[], ["SIGTERM"], ["SIGTERM"]]);
});
