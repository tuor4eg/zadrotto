import assert from "node:assert/strict";
import { it } from "node:test";

import { authorLoginFailure, rejectedAccountReason } from "@/lib/activity-logs/author-login";
import { sanitizeActivityLogMetadata } from "@/lib/activity-logs/model";

it("keeps login diagnostics after sanitization without attributing the attempt to the target", () => {
  const event = authorLoginFailure("a@example.org", "mismatch", 42);
  assert.equal(event.entityId, 42);
  assert.equal(event.entityType, "author");
  assert.equal("authorId" in event, false);
  assert.deepEqual(sanitizeActivityLogMetadata(event.metadata), {
    login: "a@example.org", reason: "mismatch", authMethod: "password", accountFound: true,
  });
  assert.equal(authorLoginFailure("abc", "unknown").metadata.accountFound, false);
  assert.equal(authorLoginFailure("abc", "turnstile").metadata.accountFound, null);
  assert.equal(authorLoginFailure("", "empty_identity").metadata.accountFound, null);
});

it("distinguishes rejected accounts from unknown identities", () => {
  const base = { status: "active", blockedAt: null, mergedIntoAuthorId: null, isSystem: false };
  assert.equal(rejectedAccountReason(null), "unknown");
  assert.equal(rejectedAccountReason({ ...base, blockedAt: new Date() }), "blocked");
  assert.equal(rejectedAccountReason({ ...base, verifiedAt: null }), "unverified");
  assert.equal(rejectedAccountReason({ ...base, isPrimary: false }), "secondary");
  for (const status of ["pending_email", "pending_approval", "rejected"]) {
    assert.equal(rejectedAccountReason({ ...base, status }), status);
  }
});
