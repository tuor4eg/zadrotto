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
