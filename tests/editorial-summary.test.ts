import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildEditorialSummaryContext,
  EDITORIAL_SUMMARY_SYSTEM_PROMPT,
  getEditorialSummarySourceHash,
  getGeneratedEditorialSummaryWrite,
  hasRussianEditorialDescription,
  isEditorialSummaryResponse,
  isEditorialSummaryStale,
  nextEditorialSummaryAvailableAt,
  prepareManualEditorialSummary,
  resolvePublicMediaDescription,
  type EditorialSummarySource,
} from "../src/lib/media/editorial-summary";
import { runEditorialSummaryFlow } from "../src/lib/media/editorial-summary-flow";
import { getAdminEditorialSummaryState, parseAdminMediaSort } from "../src/lib/media/admin-editorial-summary";

const source: EditorialSummarySource = {
  title: "Пример",
  originalTitle: "Example",
  mediaType: "game",
  releaseYear: 2020,
  description: "История о путешествии по вымышленному миру.",
  metadataFacts: { genres: ["Приключение"], developers: ["Студия"], unrelated: "не используется" },
};
const description = "Это приключенческая игра о путешествии по вымышленному миру. Она сочетает исследование локаций с историей, созданной студией разработчиков.";

test("admin list distinguishes AI outcomes and accepts its private date sort", () => {
  const prompt = "Редакционная инструкция";
  const sourceHash = getEditorialSummarySourceHash(source, prompt);
  const summary = { source, sourceHash, prompt, locked: false };
  assert.equal(getAdminEditorialSummaryState({ ...summary, status: null }), "missing");
  assert.equal(getAdminEditorialSummaryState({ ...summary, status: "ready" }), "ready");
  assert.equal(getAdminEditorialSummaryState({ ...summary, status: "unusable" }), "unusable");
  assert.equal(getAdminEditorialSummaryState({ ...summary, status: "ready", prompt: "Новый prompt" }), "stale");
  assert.equal(getAdminEditorialSummaryState({ ...summary, status: "ready", locked: true, prompt: "Новый prompt" }), "locked");
  assert.equal(parseAdminMediaSort("editorial_attempted_at"), "editorial_attempted_at");
  assert.equal(parseAdminMediaSort("unknown"), "title");
});

test("production jobs worker receives AI credentials and Redis for summary generation", () => {
  const compose = readFileSync("docker-compose.yml", "utf8");
  const worker = compose.slice(compose.indexOf("  jobs-worker-critical:"), compose.indexOf("\n  redis:"));
  assert.match(worker, /AI_PROVIDER_CREDENTIALS_KEY: \$\{AI_PROVIDER_CREDENTIALS_KEY\}/);
  assert.match(worker, /REDIS_URL: \$\{REDIS_URL:-redis:\/\/redis:6379\}/);
});

test("editorial summary prompt preserves every Russian source description", () => {
  assert.match(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /Если исходное описание написано по-русски, не переписывай и не улучшай его/);
  assert.match(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /только тогда, когда исходное описание отсутствует или написано не по-русски/);
  assert.match(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /Редакционная инструкция задаёт только тон и стиль/);
  assert.match(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /не может отменить правило сохранения русскоязычного исходного описания/);
});

test("Russian source descriptions bypass AI and win over an older generated summary", async () => {
  assert.equal(hasRussianEditorialDescription("Короткое описание с English названием."), true);
  assert.equal(hasRussianEditorialDescription("An English description with названием."), false);
  assert.equal(hasRussianEditorialDescription(null), false);
  assert.equal(resolvePublicMediaDescription({ description: source.description, editorialSummary: "Старая AI-справка." }), source.description);
  assert.equal(resolvePublicMediaDescription({ description: "English source.", editorialSummary: "Русская AI-справка." }), "Русская AI-справка.");

  let generated = false;
  const result = await runEditorialSummaryFlow({
    mediaItemId: 7,
    source: { ...source, locked: false, sourceHash: null },
    prompt: "Редакционная инструкция",
    generate: async () => { generated = true; return { value: { description, usable: true }, modelId: "test" }; },
    save: async () => true,
  });
  assert.equal(result, "source-russian");
  assert.equal(generated, false);
});

test("batch generation is spaced across scheduled slots", () => {
  const now = new Date("2026-09-13T12:00:00.000Z");
  const first = nextEditorialSummaryAvailableAt(null, now);
  const second = nextEditorialSummaryAvailableAt(first, now);
  assert.equal(first.toISOString(), now.toISOString());
  assert.equal(second.getTime() - first.getTime(), 15_000);
  assert.equal(nextEditorialSummaryAvailableAt(second, new Date(now.getTime() + 60_000)).getTime(), now.getTime() + 60_000);
});

test("context selects relevant metadata and hash changes with source or prompt", () => {
  assert.deepEqual(buildEditorialSummaryContext(source).facts, {
    developers: ["Студия"], genres: ["Приключение"],
  });
  const hash = getEditorialSummarySourceHash(source, "Редакционная инструкция");
  assert.equal(hash, getEditorialSummarySourceHash({ ...source, metadataFacts: { unrelated: "другое", developers: ["Студия"], genres: ["Приключение"] } }, "Редакционная инструкция"));
  assert.notEqual(hash, getEditorialSummarySourceHash(source, "Новая инструкция"));
  assert.notEqual(hash, getEditorialSummarySourceHash({ ...source, description: "Новый текст" }, "Редакционная инструкция"));
  assert.notEqual(hash, getEditorialSummarySourceHash({ ...source, metadataFacts: { ...source.metadataFacts, genres: ["Экшен"] } }, "Редакционная инструкция"));
  assert.equal(isEditorialSummaryStale({ locked: false, sourceHash: hash, currentHash: hash }), false);
  assert.equal(isEditorialSummaryStale({ locked: false, sourceHash: hash, currentHash: "changed" }), true);
  assert.equal(isEditorialSummaryStale({ locked: true, sourceHash: hash, currentHash: "changed" }), false);
});

test("editorial prompt controls the tone while system prompt keeps factual constraints", () => {
  assert.match(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /Редакционная инструкция задаёт только тон и стиль/);
  assert.doesNotMatch(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /Стиль нейтральный/);
  assert.match(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /Не выдумывай факты/);
  assert.match(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /Недостаток материала для желаемой длины сам по себе не причина для отказа/);
});

test("structured output accepts short Russian prose and rejects malformed answers", () => {
  assert.equal(isEditorialSummaryResponse({ description, usable: true }), true);
  assert.equal(isEditorialSummaryResponse({ description: "", usable: false }), true);
  assert.equal(isEditorialSummaryResponse({ description, usable: "true" }), false);
  assert.equal(isEditorialSummaryResponse({ description: "English description. Another sentence.", usable: true }), false);
  assert.equal(isEditorialSummaryResponse({ description: "а".repeat(401) + ".", usable: true }), false);
  assert.equal(isEditorialSummaryResponse({ description, usable: true, reason: "extra" }), false);
});

test("generation saves usable and unusable results; locked and current records skip AI", async () => {
  const saved: Array<{ description: string | null; sourceHash: string; modelId: string }> = [];
  let calls = 0;
  const generationSource = { ...source, description: "An English source description." };
  const run = (input: { locked: boolean; sourceHash: string | null; usable: boolean; force?: boolean }) =>
    runEditorialSummaryFlow({
      mediaItemId: 7,
      source: { ...generationSource, locked: input.locked, sourceHash: input.sourceHash },
      prompt: "Редакционная инструкция",
      force: input.force,
      generate: async () => { calls++; return { value: input.usable ? { description, usable: true } : { description: "", usable: false }, modelId: "test-model" }; },
      save: async (result) => { saved.push(result); return true; },
    });
  const hash = getEditorialSummarySourceHash(generationSource, "Редакционная инструкция");
  assert.equal(await run({ locked: true, sourceHash: null, usable: true }), "locked");
  assert.equal(await run({ locked: false, sourceHash: hash, usable: true }), "current");
  assert.equal(calls, 0);
  assert.equal(await run({ locked: false, sourceHash: null, usable: true }), "ready");
  assert.equal(saved.at(-1)?.description, description);
  assert.equal(saved.at(-1)?.modelId, "test-model");
  assert.equal(await run({ locked: false, sourceHash: null, usable: false }), "unusable");
  assert.equal(saved.at(-1)?.description, null);
  assert.equal(await run({ locked: false, sourceHash: hash, usable: true, force: true }), "ready");
  assert.equal(calls, 3);
});

test("manual editing locks the text and invalid responses are never saved", async () => {
  assert.deepEqual(prepareManualEditorialSummary("  Ручная справка.  "), {
    summary: "Ручная справка.", status: "ready", locked: true, sourceHash: null,
  });
  assert.throws(() => prepareManualEditorialSummary(" "));
  let saved = false;
  await assert.rejects(runEditorialSummaryFlow({
    mediaItemId: 7,
    source: { ...source, description: "English source.", locked: false, sourceHash: null },
    prompt: "Редакционная инструкция",
    generate: async () => ({ value: { description: "Too short", usable: true }, modelId: "test" }),
    save: async () => { saved = true; return true; },
  }));
  assert.equal(saved, false);
  assert.equal(await runEditorialSummaryFlow({
    mediaItemId: 7,
    source: { ...source, description: "English source.", locked: false, sourceHash: null },
    prompt: "Редакционная инструкция",
    generate: async () => ({ value: { description, usable: true }, modelId: "test" }),
    save: async () => false,
  }), "changed");
  assert.deepEqual(getGeneratedEditorialSummaryWrite({
    description: null,
    previousSummary: "Прежняя справка.",
    previousGeneratedAt: new Date("2026-01-01"),
    now: new Date("2026-02-01"),
  }), {
    summary: "Прежняя справка.",
    status: "unusable",
    generatedAt: new Date("2026-01-01"),
  });
});

test("deduplication is enforced by a partial unique index and conflict-safe enqueue", () => {
  const migration = readFileSync("drizzle-archive/pre-baseline/0086_media_item_editorial_summaries.sql", "utf8");
  const query = readFileSync("src/db/queries/editorial-summaries.ts", "utf8");
  assert.match(migration, /CREATE UNIQUE INDEX "job_runs_editorial_summary_active_unique"/);
  assert.match(migration, /"status" IN \('queued', 'running'\)/);
  assert.match(query, /onConflictDoNothing\(\)/);
});

test("public page prefers the editorial summary and keeps source description as fallback", () => {
  const page = readFileSync("src/app/media/[code]/page.tsx", "utf8");
  const query = readFileSync("src/db/queries/media-items.ts", "utf8");
  assert.match(page, /const publicDescription = resolvePublicMediaDescription\(item\)/);
  assert.match(page, /description: publicDescription/);
  assert.match(page, /resolvePublicMediaDescription\(item\) \?\? formatMediaItemSummary\(item\)/);
  assert.match(query, /editorialSummary: mediaItemEditorialSummaries\.summary/);
});

test("music summary context includes artist facts and deduplicated members without operational fields", () => {
  const context = buildEditorialSummaryContext({ ...source, mediaType: "music", metadataFacts: {
    artistType: "Group", country: "RU", beginDate: "1988", endDate: "2014", ended: true,
    members: [{ name: "Участник", id: "private-id" }, { name: "Участник" }],
    musicbrainzTracklistLastAttemptAt: "2026-01-01", tracklistError: { code: "http-503" },
  } });
  assert.deepEqual(context.facts, { artistType: "Group", beginDate: "1988", country: "RU", endDate: "2014", members: ["Участник"], activityStatus: "Деятельность завершена" });
  assert.match(EDITORIAL_SUMMARY_SYSTEM_PROMPT, /Не описывай карточку/);
});
