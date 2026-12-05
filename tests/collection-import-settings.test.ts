import assert from "node:assert/strict";
import test from "node:test";
import { isKinopoiskRequestTimeoutSeconds } from "../src/lib/collection-import/settings";
import { createVotesPageLoader } from "../src/lib/collection-import/kinopoisk/http";
import { downloadSlice } from "../src/lib/collection-import/kinopoisk/download-slice";
import { votesPage } from "./fixtures/kinopoisk/background";

test("Kinopoisk timeout accepts only whole seconds within configured limits", () => {
  for (const value of [5, 10, 30, 120]) assert.equal(isKinopoiskRequestTimeoutSeconds(value), true);
  for (const value of [null, undefined, "30", 0, 4, 121, 10.5, NaN, Infinity]) {
    assert.equal(isKinopoiskRequestTimeoutSeconds(value), false);
    if (value !== undefined) assert.throws(() => createVotesPageLoader(undefined, undefined, value as number), /invalid-setting/);
  }
});

test("download passes the persisted timeout and cancellation signal to the page loader", async () => {
  const signal = new AbortController().signal;
  let receivedTimeout: number | undefined;
  const result = await downloadSlice("1", { nextPage: 1, total: null, downloaded: 0 }, signal,
    (onRequest, receivedSignal, timeout) => {
      receivedTimeout = timeout;
      assert.equal(receivedSignal, signal);
      return async () => { onRequest?.(); return { html: votesPage(17, 1), status: 200 }; };
    }, 30);
  assert.equal(receivedTimeout, 30);
  assert.equal(result.complete, true);
  assert.equal(result.requests, 1);
});
