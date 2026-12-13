import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAniListCreatorFailureActivity } from "../src/lib/media/anilist-creators-backfill-error";

test("creator roster diagnostics identify the entry, run, provider and precise controlled cause", () => {
  const activity = buildAniListCreatorFailureActivity({ mediaItemId: 4115, title: "Wicked City", runId: 546107, error: new Error("INVALID_ANILIST_ROSTER") });
  assert.equal(activity.action, "media.metadata-backfill.failed");
  assert.equal(activity.entityId, 4115);
  assert.equal(activity.entityLabel, "Wicked City");
  assert.equal(activity.metadata.runId, 546107);
  assert.equal(activity.metadata.stage, "creators");
  assert.equal(activity.metadata.provider, "anilist");
  assert.match(activity.message, /INVALID_ANILIST_ROSTER.*#546107/);
});

test("unexpected exceptions are redacted and HTTP failures retain only their status code", () => {
  const input = { mediaItemId: 4115, title: "Wicked City" };
  const activity = buildAniListCreatorFailureActivity({ ...input, error: new Error("https://user:SECRET@private.example?token=TOKEN") });
  assert.doesNotMatch(JSON.stringify(activity), /SECRET|private\.example|TOKEN/);
  assert.equal(activity.metadata.errorCode, "snapshot-operation-failed");
  const http = buildAniListCreatorFailureActivity({ ...input, error: Object.assign(new Error("SECRET"), { status: 500 }) });
  assert.equal(http.metadata.errorCode, "provider-http-500");
});
