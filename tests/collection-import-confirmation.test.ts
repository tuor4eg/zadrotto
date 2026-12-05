import assert from "node:assert/strict";
import test from "node:test";
import { candidateKey, parseImportConfirmation, selectImportCandidates } from "../src/lib/collection-import/confirmation";
import type { PublicCandidate } from "../src/lib/collection-import/background-model";

const candidate: PublicCandidate = { mediaType: "film", externalId: "12", mediaItemId: 7, title: "A", originalTitle: null, releaseYear: 2000 };
const archive: PublicCandidate = { ...candidate, externalId: null };
const rows = [
  { position: 1, preview: { category: "existing_by_id" as const, preselected: true, candidates: [candidate] } },
  { position: 2, preview: { category: "title_year_review" as const, preselected: false, candidates: [archive] } },
  { position: 3, preview: { category: "ambiguous" as const, preselected: false, candidates: [candidate, archive] } },
];
test("confirmation defaults to stored preview selection and explicit rating overwrite", () => {
  const input = parseImportConfirmation({});
  assert.deepEqual(input, { choices: {}, transferRatings: true, overwriteRatings: false });
  assert.deepEqual(selectImportCandidates(rows, input!), [
    { position: 1, candidate }, { position: 2, candidate: null }, { position: 3, candidate: null },
  ]);
  assert.equal(parseImportConfirmation({ transferRatings: "true" }), null);
  assert.equal(parseImportConfirmation({ choices: { "1": { mediaItemId: 99 } } }), null);
});
test("confirmation validates candidate identity and positions against saved preview", () => {
  const select = (choices: Record<string, { included?: boolean; candidate?: string }>) => selectImportCandidates(rows, { choices, transferRatings: true, overwriteRatings: false });
  assert.equal(select({ "99": { included: true } }), null);
  assert.equal(select({ "1": { candidate: "film:12:99" } }), null);
  assert.equal(select({ "3": { included: true } }), null);
  assert.equal(select({ "3": { included: true, candidate: candidateKey(archive) } })?.[2].candidate, archive);
  assert.equal(select({ "2": { included: true } })?.[1].candidate, archive);
  assert.equal(select({ "1": { included: false } })?.[0].candidate, null);
});
