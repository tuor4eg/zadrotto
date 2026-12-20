import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  orderedQuizOptions,
  validateQuizAnswerGroups,
} from "@/db/queries/quiz-answer-groups";

describe("guess-all answer groups", () => {
  const explicit = { mediaItemIds: [2, 1] };
  const series = { seriesId: 7 };
  const available = new Map([[1, "Первая"], [2, "Вторая"]]);

  it("requires at least two answers and valid sources, without a ten-answer cap", () => {
    assert.throws(() => validateQuizAnswerGroups([explicit]), /минимум два/);
    assert.throws(() => validateQuizAnswerGroups([explicit, { mediaItemIds: [] }]), /№2/);
    assert.throws(() => validateQuizAnswerGroups([{ seriesId: 0 }, explicit]), /№1/);
    assert.throws(() => validateQuizAnswerGroups([explicit, { ...explicit, ...series }]), /№2/);
    validateQuizAnswerGroups(Array.from({ length: 25 }, (_, i) => ({ mediaItemIds: [i + 1] })));
  });

  it("preserves the manual order and expands a series as a single answer", () => {
    assert.deepEqual(orderedQuizOptions([explicit, series], [
      available, new Map([[5, "Пятая"], [6, "Шестая"]]),
    ]), [[2, 1], [5, 6]]);
  });

  it("rejects unavailable manual options and empty series", () => {
    assert.throws(() => orderedQuizOptions([explicit], [new Map([[2, "Вторая"]])]), /№1/);
    assert.throws(() => orderedQuizOptions([explicit, series], [available, new Map()]), /№2/);
  });

  it("names the colliding record and both answer numbers", () => {
    assert.throws(() => orderedQuizOptions([explicit, series], [available, new Map([[1, "Первая"]])]), /Первая.*№1 и №2/);
    assert.throws(() => orderedQuizOptions([{ mediaItemIds: [2, 2] }], [available]), /Вторая.*№1/);
  });
});
