import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";
import { isQuizAudioObjectKey, quizAudioFields, uploadQuizAudio } from "../src/lib/quizzes/audio";
import { resolveQuizImageUrl } from "../src/lib/quizzes/images";

it("keeps classic text and both generations of WebP hints separate from audio", () => {
  const id = randomUUID();
  for (const key of [null, `quizzes/${id}.webp`, `quizzes/images/${id}.webp`]) {
    assert.deepEqual(quizAudioFields(key), { hintFormat: "image", audioUrl: null });
    assert.equal(resolveQuizImageUrl(key), key && `/quiz-images/${key}`);
  }
  const key = `quizzes/audio/${id}.mp3`;
  assert.deepEqual(quizAudioFields(key), { hintFormat: "audio", audioUrl: `/quiz-images/${key}` });
  assert.equal(resolveQuizImageUrl(key), null);
  for (const invalid of [`quizzes/${id}.mp3`, `quizzes/images/${id}.mp3`, key + "/..", "quizzes/audio/song.mp3"]) {
    assert.equal(isQuizAudioObjectKey(invalid), false);
  }
});

it("rejects fake MP3 and oversized uploads before accessing storage", async () => {
  const fake = new File(["not mp3"], "answer.mp3", { type: "audio/mpeg" });
  assert.deepEqual(await uploadQuizAudio(fake), { ok: false, error: "audio-invalid" });
  const large = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "answer.mp3");
  assert.deepEqual(await uploadQuizAudio(large), { ok: false, error: "audio-too-large" });
});

it("keeps playback independent from opening a quiz or swiping to another question", () => {
  const card = readFileSync("src/app/main/archive-riddle.tsx", "utf8");
  const player = readFileSync("src/components/quizzes/quiz-audio-player.tsx", "utf8");
  const detail = readFileSync("src/components/quizzes/quiz-detail-content.tsx", "utf8");
  assert.match(card, /<section[^>]*onClick=\{openQuiz\}/);
  assert.match(card, /event\.target\.closest\("\[data-quiz-player\]"\)\) return;/);
  assert.match(card, /<div data-quiz-player[^>]*>\s*<QuizAudioPlayer src=\{quiz.audioUrl\}/);
  assert.match(player, /data-quiz-scroll/);
  assert.match(detail, /target.closest\(.*data-quiz-scroll/);
  assert.match(player, /player.current\?\.destroy\(\)/);
});
