import assert from "node:assert/strict";
import { test } from "node:test";
import { describeFeedEvent } from "../src/app/feed/presentation";
import type { FeedItem } from "../src/lib/feed/model";

test("daily group descriptions use full count independently of loaded slides", () => {
  const item = { kind: "media", actorName: "Антон", groupTotal: 2000, groupedMedia: Array(10).fill({}) } as FeedItem;
  assert.equal(describeFeedEvent(item), "Антон добавил 2000 записей");
  assert.equal(describeFeedEvent({ ...item, kind: "wanted", groupTotal: 21 }), "Антон добавил 21 запись в желаемое");
  assert.equal(describeFeedEvent({ ...item, groupTotal: undefined }), "Антон добавил 10 записей");
});
