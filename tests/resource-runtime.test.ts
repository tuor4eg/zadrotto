import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

type Dependencies = Record<string, unknown>;
function load<T>(path: string, dependencies: Dependencies, env: Record<string, string> = {}, globals: Record<string, unknown> = {}) {
  const sandboxModule = { exports: {} as T };
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, { module: sandboxModule, exports: sandboxModule.exports, process: { env }, ...globals,
    require(name: string) {
      assert.ok(name in dependencies, `Unexpected dependency ${name}`);
      return dependencies[name];
    },
  }, { filename: path });
  return sandboxModule.exports;
}
function runtime() {
  return load<typeof import("../src/lib/services/runtime-profile")>("src/lib/services/runtime-profile.ts", {
    "@/lib/jobs/scheduling": { isJobQueue: (value: string) => ["critical", "interactive", "background"].includes(value) },
  });
}

test("runtime roles enforce fixed budgets and cannot change once used", () => {
  const expected = { app: [3, 2], scheduler: [1, 0], critical: [2, 0], interactive: [2, 1], background: [2, 1] } as const;
  for (const [role, [main, music]] of Object.entries(expected)) {
    const profile = runtime();
    profile.configureRuntimeRole(role as keyof typeof expected);
    const budget = profile.getRuntimeProfile();
    assert.equal(budget.mainDatabaseConnections, main);
    assert.equal(budget.musicBrainzConnections, music);
    assert.throws(() => profile.configureRuntimeRole(role === "app" ? "background" : "app"), /RUNTIME_ROLE_ALREADY_IN_USE/);
  }
  assert.equal(runtime().getRuntimeProfile().mainDatabaseConnections, 3);
});

test("worker requires one explicit queue with no wildcard or fallback", () => {
  const profile = runtime();
  for (const value of ["critical", "interactive", "background"]) assert.equal(profile.parseWorkerQueue(["--queue", value]), value);
  for (const args of [[], ["--queue"], ["--queue", "all"], ["--queue=critical"], ["--queue", "critical", "--queue", "background"]]) {
    assert.throws(() => profile.parseWorkerQueue(args), /requires --queue/);
  }
});

test("main pool respects role cap even with a larger deployment override", () => {
  for (const role of ["app", "scheduler", "critical", "interactive", "background"] as const) {
    for (const override of [undefined, "1", "100", "invalid", "0"]) {
      const profile = runtime();
      profile.configureRuntimeRole(role);
      let max = 0;
      const service = load<typeof import("../src/lib/services/postgres")>("src/lib/services/postgres.ts", {
        postgres: (_dsn: string, options: { max: number }) => { max = options.max; return {}; },
        "./runtime-profile": profile, "./health": {},
      }, { DATABASE_URL: "postgres://unused", ...(override === undefined ? {} : { DATABASE_MAX_CONNECTIONS: override }) });
      service.createPostgresClient();
      assert.equal(max, override === "1" ? 1 : profile.getRuntimeProfile().mainDatabaseConnections);
    }
  }
});

test("MusicBrainz pools apply role limits; critical and scheduler reject before DSN or connection access", async () => {
  for (const role of ["app", "scheduler", "critical", "interactive", "background"] as const) {
    const profile = runtime();
    profile.configureRuntimeRole(role);
    let dsnReads = 0;
    let clients = 0;
    let closed = 0;
    let max = 0;
    const service = load<typeof import("../src/lib/providers/musicbrainz")>("src/lib/providers/musicbrainz.ts", {
      "server-only": {},
      postgres: (options: { max: number }) => { clients++; max = options.max; return { end: async () => { closed++; } }; },
      "@/lib/services/runtime-profile": profile,
      "@/db/queries/cover-settings": { getMusicBrainzDsn: async () => { dsnReads++; return "configured"; } },
      "./musicbrainz-dsn": { parseMusicBrainzDsn: () => ({ host: "localhost", port: 5432, database: "unused", user: "unused", password: "unused", ssl: false }) },
    });
    const cap = profile.getRuntimeProfile().musicBrainzConnections;
    if (!cap) {
      await assert.rejects(service.getMusicBrainzClient(), /MUSICBRAINZ_DISABLED_FOR_RUNTIME_ROLE/);
      assert.equal(dsnReads, 0);
      assert.equal(clients, 0);
    } else {
      await Promise.all([service.getMusicBrainzClient(), service.getMusicBrainzClient()]);
      assert.equal(clients, 1, "concurrent access shares a single lazy pool");
      assert.equal(max, cap);
      await service.closeMusicBrainzClient();
      assert.equal(closed, 1);
    }
  }
});

test("deployment declares one worker per queue with bounded heap and container budgets", () => {
  const compose = readFileSync("docker-compose.yml", "utf8");
  assert.doesNotMatch(compose, /^  jobs-worker:$/m);
  for (const [queue, heap, memory] of [["critical", 128, 256], ["interactive", 256, 512], ["background", 256, 512]] as const) {
    const section = compose.split(`  jobs-worker-${queue}:`)[1]?.split(/^  \S/m)[0];
    assert.ok(section, `missing ${queue} service`);
    assert.match(section, new RegExp(`--max-old-space-size=${heap}.*--queue, ${queue}`));
    assert.match(section, new RegExp(`mem_limit: ${memory}m`));
  }
  assert.match(compose.split("  jobs-worker-background:")[1], /cpus: 0\.5/);
  const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
  for (const name of ["jobs:scheduler", "jobs:worker", "jobs:worker:critical"]) {
    assert.doesNotMatch(scripts[name], /NODE_OPTIONS=/);
    assert.match(scripts[name], /node --conditions=react-server --max-old-space-size=/);
  }
});


test("worker sets role before registry import, awaits one execution and never steals another queue", async () => {
  let configured = false;
  let executing = false;
  let executions = 0;
  let claims = 0;
  let recoveries = 0;
  const signals = new Map<string, () => void>();
  const errors: unknown[] = [];
  let finish!: () => void;
  const done = new Promise<void>(resolve => { finish = resolve; });
  load("src/jobs/worker.ts", {
    "dotenv/config": {},
    "@/lib/services/runtime-profile": {
      parseWorkerQueue(args: string[]) { assert.deepEqual([...args], ["--queue", "interactive"]); return "interactive"; },
      configureRuntimeRole(role: string) { assert.equal(role, "interactive"); configured = true; },
    },
    "./runtime": { JOB_WORKER_POLL_MS: 1, JOB_RECOVERY_POLL_MS: 1 },
    "@/db": { getDbClient: () => ({ end: async () => { finish(); } }) },
    "@/lib/services/redis": { closeRedisClient: async () => {} },
    "@/lib/providers/musicbrainz": { closeMusicBrainzClient: async () => {} },
    "@/lib/jobs/handlers": { get jobHandlerRegistry() { assert.equal(configured, true); return new Map(); } },
    "@/db/queries/jobs": {
      claimNextJobRun: async (input: { queue: string }) => {
        assert.equal(input.queue, "interactive");
        assert.equal(executing, false, "claim cannot race active execution");
        claims++;
        if (claims === 1) return { id: 1 };
        assert.equal(executions, 1);
        signals.get("SIGTERM")!();
        return null;
      },
      recoverExpiredJobRuns: async () => { recoveries++; },
    },
    "@/lib/jobs/worker": { executeClaimedJobRun: async () => {
      executing = true;
      await new Promise(resolve => setTimeout(resolve, 5));
      executions++;
      executing = false;
    } },
  }, {}, {
    process: { env: {}, pid: 1, argv: ["node", "worker.ts", "--queue", "interactive"], on: (signal: string, handler: () => void) => signals.set(signal, handler) },
    AbortController, setTimeout, clearTimeout, console: { error: (...args: unknown[]) => { errors.push(args); } },
  });
  await done;
  assert.equal(claims, 2);
  assert.equal(executions, 1);
  assert.equal(recoveries, 0);
  assert.deepEqual(errors, []);
});
