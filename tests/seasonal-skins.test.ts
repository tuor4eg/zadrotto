import { previewSnowflake } from "../src/components/seasonal-skins/new-year/effects";
import { parseEffects, chooseEffect } from "../src/lib/seasonal-skins/snowflake";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  getSkinStatus,
  isSkinId,
  resolveSkinState,
} from "../src/lib/seasonal-skins/model";

const startsAt = new Date("2026-12-31T23:00:00+03:00");
const endsAt = new Date("2027-01-01T01:00:00+03:00");
const settings = { enabled: true, skinId: "new-year", startsAt, endsAt };

describe("seasonal skins", () => {
  it("accepts only registered skin IDs", () => {
    assert.equal(isSkinId("new-year"), true);
    for (const id of [null, undefined, "", "unknown", "constructor", ["new-year"], 1]) {
      assert.equal(isSkinId(id), false);
    }
  });

  for (const [now, status, transition] of [
    [new Date(startsAt.getTime() - 1), "scheduled", startsAt],
    [startsAt, "active", endsAt],
    [new Date(endsAt.getTime() - 1), "active", endsAt],
    [endsAt, "ended", null],
  ] as const) {
    it(`is ${status} at ${now.toISOString()}`, () => {
      assert.equal(getSkinStatus(settings, now), status);
      assert.deepEqual(resolveSkinState(settings, now), {
        activeSkinId: status === "active" ? "new-year" : null,
        serverTime: now.toISOString(),
        nextTransitionAt: transition?.toISOString() ?? null,
        preview: false,
      });
    });
  }

  it("supports open start and end dates independently", () => {
    const early = new Date(startsAt.getTime() - 1);
    const openStart = resolveSkinState({ ...settings, startsAt: null }, early);
    assert.equal(openStart.activeSkinId, "new-year");
    assert.equal(openStart.nextTransitionAt, endsAt.toISOString());

    const openEnd = resolveSkinState({ ...settings, endsAt: null }, endsAt);
    assert.equal(openEnd.activeSkinId, "new-year");
    assert.equal(openEnd.nextTransitionAt, null);
  });

  it("keeps disabled and unavailable skins inactive without transitions", () => {
    for (const [enabled, skinId, status] of [
      [false, null, "disabled"],
      [false, "new-year", "disabled"],
      [true, null, "unavailable"],
      [true, "unknown", "unavailable"],
    ] as const) {
      const config = { ...settings, enabled, skinId };
      assert.equal(getSkinStatus(config, startsAt), status);
      assert.deepEqual(resolveSkinState(config, startsAt), {
        activeSkinId: null,
        serverTime: startsAt.toISOString(),
        nextTransitionAt: null,
        preview: false,
      });
    }
  });

  it("allows an authorized preview outside the schedule even when disabled", () => {
    const disabled = { ...settings, enabled: false };
    assert.deepEqual(resolveSkinState(disabled, endsAt, "new-year"), {
      activeSkinId: "new-year",
      serverTime: endsAt.toISOString(),
      nextTransitionAt: null,
      preview: true,
    });
    assert.equal(resolveSkinState(disabled, endsAt).activeSkinId, null);
  });

  it("ignores an unknown preview and preserves the public schedule", () => {
    assert.deepEqual(
      resolveSkinState(settings, startsAt, "unknown"),
      resolveSkinState(settings, startsAt),
    );
  });
});

it("validates snowflake probabilities and interval", () => {
  const form = new FormData();
  const valid = { fireworks: 33, postcard: 33, bonus: 34, interval: 1.2 };
  for (const [key, value] of Object.entries(valid)) form.set(key, String(value));
  assert.deepEqual(parseEffects(form), valid);
  assert.equal(chooseEffect(0.33, true, valid), "postcard");
  assert.equal(chooseEffect(0.66, true, valid), "bonus");
  for (const interval of ["", "0.9", "1.25", "10.1"]) {
    form.set("interval", interval);
    assert.equal(parseEffects(form), null);
  }
  form.set("interval", "1");
  for (const value of ["", "0", "35", "33.5", "-1", "101"]) {
    form.set("bonus", value);
    assert.equal(parseEffects(form), null);
  }
});

it("preview only reads active participation, including first and repeated catches", async t => {
  const effects = { fireworks: 0, postcard: 0, bonus: 100, interval: 1 };
  let participant: object | null = null;
  const request = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/quizzes/active/status");
    assert.equal(init.method, "GET");
    return Response.json({ participant });
  });
  const roll = () => previewSnowflake(new AbortController().signal, effects);
  assert.equal((await roll()).effect, "fireworks");
  const playing = { quizId: 7, type: "mosaic", completed: false, outcome: null, bonusPoints: 0 };
  participant = playing;
  const bonus = { effect: "bonus", quizId: 7, type: "mosaic", revived: false };
  assert.deepEqual(await roll(), bonus);
  assert.deepEqual(await roll(), bonus);
  participant = { ...playing, bonusPoints: 1 };
  assert.deepEqual(await roll(), bonus);
  participant = { ...playing, completed: true, outcome: "exhausted" };
  assert.deepEqual(await roll(), { ...bonus, revived: true });
  participant = { ...playing, completed: true, outcome: "correct" };
  assert.equal((await roll()).effect, "fireworks");
  assert.equal(request.mock.callCount(), 6);
});
