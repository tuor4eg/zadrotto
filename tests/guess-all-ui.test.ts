import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GuessAllAnswers } from "../src/components/quizzes/guess-all-answers";
import { GuessAllCounter } from "../src/components/quizzes/quiz-lives-counter";
import { QuizRules } from "../src/components/quizzes/quiz-rules";

test("guess-all shows known slots and hides the unknown total", () => {
  const row = (total: number) => renderToStaticMarkup(createElement(GuessAllAnswers, { quizId: 1, total, points: 0, reveal: false }));
  assert.equal(row(0), "");
  assert.equal(row(5).match(/Ответ пока не найден/g)?.length, 5);
  assert.match(row(10), /flex-wrap/);
  assert.doesNotMatch(row(10), /overflow-x-auto|Ещё ответы/);
  assert.match(row(21), /Ещё ответы/);
  assert.equal(row(10000).match(/Ответ пока не найден/g)?.length, 20);
  assert.match(renderToStaticMarkup(createElement(GuessAllCounter, { points: 0, total: null })), /aria-label="Набрано очков: 0"/);
  assert.match(renderToStaticMarkup(createElement(GuessAllCounter, { points: 1, total: 5 })), /Набрано очков: 1 из 5/);
});

test("guess-all rules explain scoring, the cooldown and reveal", () => {
  const rules = renderToStaticMarkup(createElement(QuizRules, { type: "guess-all" }));
  assert.match(rules, /одно очко/);
  assert.match(rules, /30 секунд/);
  assert.match(rules, /откроются пропущенные ответы/);
});

test("quiz rules show the available controls and starting limit without seasonal spoilers", () => {
  for (const type of ["classic", "mosaic", "guess-all"] as const) {
    const rules = renderToStaticMarkup(createElement(QuizRules, { type, budget: 7 }));
    assert.match(rules, /disabled[^>]*>Начать игру</);
    assert.match(rules, /disabled[^>]*>Продолжить поиск в архиве</);
    assert.match(rules, /disabled[^>]*>Проверить догадку/);
    assert.doesNotMatch(rules, /снежин|❄|Искать ответ в архиве/i);
    if (type !== "guess-all") assert.match(rules, /× 7</);
  }
});
