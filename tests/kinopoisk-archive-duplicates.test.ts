import assert from "node:assert/strict";
import test from "node:test";

import { previewForResolution } from "../src/lib/collection-import/background-model";
import { reviewArchiveDuplicates } from "../src/lib/collection-import/kinopoisk/archive-duplicates";
import type { Resolution } from "../src/lib/collection-import/kinopoisk/resolve";

const entry = { externalId: "2428", title: "Ведьмина служба доставки", originalTitle: "Majo no takkyûbin" };
const external = {
  status: "external", method: "tmdb_id", candidate: {
    externalId: "16859", title: "Ведьмина служба доставки", originalTitle: "魔女の宅急便", releaseYear: 1989, mediaType: "film",
  },
} satisfies Resolution;

test("Kiki's Delivery Service from TMDB is sent to review with the existing anime record", async () => {
  const unknown = { ...external, candidate: { ...external.candidate, title: "Другая запись" } };
  const [review, untouched, missing] = await reviewArchiveDuplicates([entry, { ...entry, title: "Другая запись" }, entry],
    [external, unknown, { status: "missing" }], async (inputs) => {
      assert.deepEqual(inputs[0], {
        title: entry.title, originalTitle: entry.originalTitle, aliases: [external.candidate.title, external.candidate.originalTitle],
      });
      assert.equal(inputs.length, 2);
      return [[{
        id: 21, code: "majo-no-takkyuubin", title: "Kiki's Delivery Service", originalTitle: null,
        aliases: ["Ведьмина служба доставки"], releaseYear: 1989, mediaType: "anime",
      }], []];
    });

  assert.deepEqual(previewForResolution(review), {
    category: "title_year_review", preselected: false, archiveDuplicate: true,
    candidates: [{ mediaItemId: 21, title: "Kiki's Delivery Service", originalTitle: null, externalId: null, releaseYear: 1989, mediaType: "anime" }],
  });
  assert.equal(untouched, unknown);
  assert.deepEqual(missing, { status: "missing" });
});

test("a failed duplicate lookup cannot silently allow a new record", async () => {
  await assert.rejects(reviewArchiveDuplicates([entry], [external], async () => { throw new Error("offline"); }), /offline/);
});
