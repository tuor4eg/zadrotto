import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MediaItemTagList } from "../src/components/archive/media-item-tags";

const tags = [
  { id: 1, code: "private", title: "Личный", isPublic: false, isMine: true, usersCount: 1 },
  { id: 2, code: "public", title: "Публичный", isPublic: true, isMine: false, usersCount: 3 },
  { id: 3, code: "own-public", title: "Свой публичный", isPublic: true, isMine: true, usersCount: 4 },
  { id: 4, code: "editorial", title: "От редакции", isPublic: true, isMine: false, isEditorial: true, usersCount: 1 },
];
const render = (items = tags, canAssign = true, isPending = false) => renderToStaticMarkup(createElement(MediaItemTagList, {
  tags: items, canAssign, isPending, onChange: () => {},
}));

test("public tags precede personal tags and names remain archive links", () => {
  const html = render();
  assert.doesNotMatch(html, /Добавили пользователей|tabular-nums/);
  assert.ok(html.indexOf('tag=public') < html.indexOf('tag=private'));
  assert.ok(html.indexOf('tag=editorial') < html.indexOf('tag=private'));
  for (const tag of tags) {
    assert.match(html, new RegExp(`<a [^>]*href="/archive\\?tag=${tag.code}"[^>]*>${tag.title}</a>`));

  }
});
test("cloud offers plus for ordinary public tags and cross for own tags; editorial tags have neither controls nor counts", () => {
  const html = render();
  assert.match(html, /Удалить своё назначение: Личный/);
  assert.match(html, /Удалить своё назначение: Свой публичный/);
  assert.match(html, /Добавить тег: Публичный/);
  assert.doesNotMatch(html, /Добавить тег: От редакции/);
  assert.equal((html.match(/<button/g) ?? []).length, 3);
  assert.match(html, /Выбор редакции/);
  assert.match(html, /lucide-star/);
  for (const isMine of [false, true]) {
    const editorial = render([{ ...tags[3], isMine, usersCount: 2 }]);
    assert.doesNotMatch(editorial, /<button|Добавили пользователей/);
    assert.match(editorial, /Выбор редакции/);
    assert.match(editorial, /href="\/archive\?tag=editorial"/);
  }
});
test("guests and demo without an account see editorial marks without counts or assignment buttons", () => {
  const html = render(tags.filter(tag => tag.isPublic), false);
  assert.doesNotMatch(html, /<button/);
  assert.doesNotMatch(html, /Добавили пользователей|tabular-nums/);
  assert.match(html, /Выбор редакции/);
});
test("assignment controls are disabled while a mutation is pending", () => {
  const html = render(tags, true, true);
  assert.equal((html.match(/<button[^>]*disabled=""/g) ?? []).length, 3);
});
