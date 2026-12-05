import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { ImportPreview, type ImportDetail } from "../src/app/author/(protected)/collection-imports/preview";

test("completed matching renders compact counts and import settings without loading detailed rows", () => {
  const task = {
    id: "fixture", stage: "ready", counts: { existing_by_id: 2100, new_by_id: 780, title_year_review: 60, ambiguous: 30, missing: 30, technical_error: 0 },
  } as ImportDetail;
  const html = renderToStaticMarkup(createElement(ImportPreview, {
    task, authorId: 1, enabled: true, onConfirmed: async () => {},
  }));
  assert.match(html, /Коллекция Кинопоиска/);
  assert.match(html, /2.?880/);
  assert.match(html, /Перенести мои оценки/);
  assert.match(html, /Перезаписать существующие оценки/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /id="collection-import-details"/);
  assert.doesNotMatch(html, /id="collection-results"/);
  assert.match(html, /Новые записи публикуются по правилам вашего профиля/);
});
