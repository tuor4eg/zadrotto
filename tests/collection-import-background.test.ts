import assert from "node:assert/strict";
import test from "node:test";

import { previewForResolution, publicEntry, publicPreview } from "../src/lib/collection-import/background-model";
import { downloadSlice, type DownloadCheckpoint } from "../src/lib/collection-import/kinopoisk/download-slice";
import type { Candidate } from "../src/lib/collection-import/kinopoisk/resolve";
import { votesPage } from "./fixtures/kinopoisk/background";

const start: DownloadCheckpoint = { nextPage: 1, total: null, downloaded: 0 };
const signal = new AbortController().signal;

test("accepts 9,999 and 10,000 rows and rejects 10,001 before requesting page two", async () => {
  for (const total of [9_999, 10_000, 10_001]) {
    const pages: number[] = [];
    const download = (checkpoint: DownloadCheckpoint) => downloadSlice("1", checkpoint, signal, (onRequest) => async (_, page) => {
      onRequest?.();
      pages.push(page);
      return { html: votesPage(total, page), status: 200 };
    });
    if (total > 10_000) {
      await assert.rejects(download(start), { code: "collection-too-large", retryable: false });
      assert.deepEqual(pages, [1]);
      continue;
    }
    let checkpoint = start;
    let done = false;
    while (!done) {
      const slice = await download(checkpoint);
      assert.ok(slice.requests <= 5);
      assert.equal(slice.entries[0].externalId, String(checkpoint.downloaded + 1));
      checkpoint = slice.checkpoint;
      done = slice.complete;
    }
    assert.equal(checkpoint.downloaded, total);
    assert.equal(pages.length, 50);
  }
});

test("rejects a shifted range and honors cancellation before a request", async () => {
  const slice = { nextPage: 6, total: 1300, downloaded: 1000 };
  await assert.rejects(downloadSlice("1", slice, signal, () => async () => ({ html: votesPage(1300, 5), status: 200 })), { code: "incomplete_collection" });
  await assert.rejects(downloadSlice("1", slice, AbortSignal.abort(), () => async () => assert.fail("request started")));
});

test("allowlists entry and candidate fields and marks only ID matches as preselected", () => {
  const candidate: Candidate & { cookies: string; rawResponse: object } = {
    mediaType: "film", externalId: "44", title: "Имя", originalTitle: null, releaseYear: 2020, cookies: "secret", rawResponse: {},
  };
  const entry = { ...candidate, rating: { value: 8, min: 1, max: 10, token: "secret" } };
  const preview = previewForResolution({ status: "external", method: "imdb_id", candidate });
  const title = previewForResolution({ status: "existing", method: "title_year", candidate: { ...candidate, mediaItemId: 7 } });
  assert.equal(preview.category, "new_by_id");
  assert.equal(preview.preselected, true);
  assert.equal(title.category, "title_year_review");
  assert.equal(title.preselected, false);
  assert.equal(title.candidates[0].mediaItemId, 7);
  const publicError = previewForResolution({ status: "error", stage: "tmdb_id", code: "secret-stack-trace" });
  const json = JSON.stringify([publicEntry(entry), preview, publicPreview({ ...title, candidates: [candidate] }), publicError]);
  assert.doesNotMatch(json, /secret|cookies|rawResponse|stack/);
  assert.equal(publicError.errorCode, "provider-unavailable");
});
