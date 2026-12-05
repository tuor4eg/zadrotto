import assert from "node:assert/strict";
import test from "node:test";
import { confirmationChoices, formatEntryCount, parseChoices, selectedCount } from "../src/app/author/(protected)/collection-imports/selection";

test("compact import count includes exclusions and explicit review choices", () => {
  const choices = {
    "1": { included: false, defaultSelected: true },
    "2": { included: true, defaultSelected: false, candidate: "anime:null:1790" },
    "3": { included: false, defaultSelected: false },
  };
  assert.equal(selectedCount(2880, choices, 3000), 2880);
  assert.deepEqual(confirmationChoices(choices), {
    "1": { included: false }, "2": { included: true, candidate: "anime:null:1790" }, "3": { included: false },
  });
});

test("selection storage rejects malformed and expired choices", () => {
  assert.deepEqual(parseChoices("[]"), {});
  assert.deepEqual(parseChoices(JSON.stringify({ expiresAt: Date.now() - 1, choices: { "1": { included: true } } })), {});
  const parsed = parseChoices(JSON.stringify({
    expiresAt: Date.now() + 60000,
    choices: { "1": { included: false, defaultSelected: true, raw: "discard" }, "10001": { included: true } },
  }));
  assert.deepEqual(parsed, { "1": { included: false, defaultSelected: true } });
});

test("summary uses Russian count forms", () => {
  assert.equal(formatEntryCount(1), "1 запись");
  assert.equal(formatEntryCount(2), "2 записи");
  assert.match(formatEntryCount(2880), /записей$/);
});
