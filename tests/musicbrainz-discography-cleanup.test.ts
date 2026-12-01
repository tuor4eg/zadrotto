import assert from "node:assert/strict";
import { test } from "node:test";
import { musicBrainzCleanupDecision, parseDiscographyCleanupPayload } from "@/lib/providers/musicbrainz-discography-cleanup-model";
const id = "00000000-0000-0000-0000-000000000001";
const eligible = { id, has_official_release: true, primary_type: "Album", secondary_types: [] };
test("cleanup removes only fully evidenced excluded groups and preserves ambiguous legacy RAW", () => {
  for (const primary_type of ["Album", "EP", "Single"]) assert.equal(musicBrainzCleanupDecision({ ...eligible, primary_type }, id), "keep");
  for (const patch of [{ has_official_release: false }, { primary_type: "Other" }, { secondary_types: ["Live"] }, { secondary_types: ["Compilation", "Remix"] }]) {
    assert.equal(musicBrainzCleanupDecision({ ...eligible, ...patch }, id), "remove");
  }
  for (const raw of [null, [], {}, { ...eligible, id: "other" }, { ...eligible, has_official_release: undefined }, { ...eligible, secondary_types: undefined }, { ...eligible, secondary_types: [null] }, { ...eligible, primary_type: null }, { primaryType: "Album", secondaryTypes: [], releaseStatus: "Bootleg" }]) {
    assert.equal(musicBrainzCleanupDecision(raw, id), "unknown");
  }
});
test("cleanup payload bounds leases and rejects malformed checkpoints", () => {
  assert.deepEqual(parseDiscographyCleanupPayload({}), { batchSize: 25 });
  const checkpoint = { afterId: 1, throughId: 9, processed: 1, removed: 0, skippedUnknown: 0, skippedProtected: 1 };
  assert.deepEqual(parseDiscographyCleanupPayload({ batchSize: 1, checkpoint }), { batchSize: 1, checkpoint });
  for (const input of [null, [], { batchSize: 101 }, { batchSize: 0 }, { batchSize: "1" }, { extra: true }, { checkpoint: {} }, { checkpoint: { ...checkpoint, afterId: 10 } }, { checkpoint: { ...checkpoint, skippedProtected: -1 } }]) assert.throws(() => parseDiscographyCleanupPayload(input));
});
