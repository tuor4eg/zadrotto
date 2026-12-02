import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MusicCreatorDetailsFacts } from "../src/components/archive/music-creator-details-facts";

test("music displays confirmed primary and members separately with grouped explicit work", () => {
  const creators = ["Band", "Alice", "Bob", "Unknown", "Unconfirmed"].map((name, index) => ({ id: index + 1, name, slug: name, roleCode: "musician", roleName: "Музыкант" }));
  const html = renderToStaticMarkup(createElement(MusicCreatorDetailsFacts, { creators, creatorWork: [
    { creatorId: 1, primary: true, work: [] },
    { creatorId: 2, primary: false, work: ["guitar", "vocals"] },
    { creatorId: 3, primary: false, work: ["vocals", "guitar"] },
    { creatorId: 4, primary: false, work: ["unsupported"] },
  ] }));
  assert.match(html, /Исполнитель: /);
  assert.match(html, /Участники: /);
  assert.match(html, /Alice<\/a>, <a[^>]+>Bob<\/a><\/span> \(вокал, гитара\)/);
  assert.match(html, /creator=Band&amp;type=music/);
  assert.match(html, /Unknown<\/a>/);
  assert.doesNotMatch(html, /Unconfirmed|unsupported/);
  assert.equal(renderToStaticMarkup(createElement(MusicCreatorDetailsFacts, { creators })), "");
});

test("solo primary needs no members or inferred specialty", () => {
  const html = renderToStaticMarkup(createElement(MusicCreatorDetailsFacts, {
    creators: [{ id: 1, name: "Solo", slug: "solo", roleCode: "musician", roleName: "Музыкант" }],
    creatorWork: [{ creatorId: 1, primary: true, work: [] }],
  }));
  assert.match(html, /Исполнитель/);
  assert.doesNotMatch(html, /Участники|вокал/);
});

test("member years show separate periods and explicit incomplete ranges", () => {
  const creators = ["Returning", "Joined", "Left", "Unknown"].map((name, i) => ({
    id: i + 1, name, slug: name, roleCode: "musician", roleName: "Музыкант",
  }));
  const html = renderToStaticMarkup(createElement(MusicCreatorDetailsFacts, { creators, creatorWork: [
    { creatorId: 1, primary: false, work: ["guitar"], periods: [
      { beginYear: 1990, endYear: 2000, work: ["guitar"] },
      { beginYear: 2005, endYear: 2011, work: ["guitar"] },
    ] },
    { creatorId: 2, primary: false, work: [], periods: [{ beginYear: 1995, endYear: null, work: [] }] },
    { creatorId: 3, primary: false, work: [], periods: [{ beginYear: null, endYear: 2010, work: [] }] },
    { creatorId: 4, primary: false, work: [], periods: [{ beginYear: null, endYear: null, work: [] }] },
  ] }));
  assert.match(html, /гитара; 1990–2000, 2005–2011/);
  assert.match(html, /с 1995/);
  assert.match(html, /до 2010/);
  assert.doesNotMatch(html, /н\.в\.|1990–2011/);
});


test("members sort by earliest known joining year with unknown dates last and stable ties", () => {
  const names = ["Unknown", "Later", "Returning", "SameYear", "LeftOnly"];
  const creators = names.map((name, i) => ({ id: i + 1, name, slug: name, roleCode: "musician", roleName: "Музыкант" }));
  const html = renderToStaticMarkup(createElement(MusicCreatorDetailsFacts, { creators, creatorWork: [
    { creatorId: 1, primary: false, work: [] },
    { creatorId: 2, primary: false, work: [], periods: [{ beginYear: 2000, endYear: null, work: [] }] },
    { creatorId: 3, primary: false, work: [], periods: [
      { beginYear: 2005, endYear: null, work: [] },
      { beginYear: 1980, endYear: 1990, work: [] },
    ] },
    { creatorId: 4, primary: false, work: [], periods: [{ beginYear: 2000, endYear: null, work: [] }] },
    { creatorId: 5, primary: false, work: [], periods: [{ beginYear: null, endYear: 1990, work: [] }] },
  ] }));
  const displayed = [...html.matchAll(/>(Returning|Later|SameYear|Unknown|LeftOnly)<\/a>/g)].map(match => match[1]);
  assert.deepEqual(displayed, ["Returning", "Later", "SameYear", "Unknown", "LeftOnly"]);
});

test("standalone musical works show linked creators in every assigned role", () => {
  const creators = [
    { id: 1, name: "Andrew Lloyd Webber", slug: "webber", roleCode: "composer", roleName: "Композитор" },
    { id: 1, name: "Andrew Lloyd Webber", slug: "webber", roleCode: "musician", roleName: "Исполнитель" },
    { id: 2, name: "Tim Rice", slug: "rice", roleCode: "lyricist", roleName: "Автор текста" },
    { id: 3, name: "Librettist", slug: "librettist", roleCode: "librettist", roleName: "Либреттист" },
    { id: 4, name: "Writer", slug: "writer", roleCode: "music_writer", roleName: "Автор музыки и текста" },
  ];
  const html = renderToStaticMarkup(createElement(MusicCreatorDetailsFacts, { creators, isMusicWork: true }));
  assert.match(html, /Композиторы: .*Andrew Lloyd Webber/);
  assert.match(html, /Авторы текста: .*Tim Rice/);
  assert.match(html, /Либреттисты: .*Librettist/);
  assert.match(html, /Авторы музыки и текста: .*Writer/);
  assert.match(html, /Исполнители: .*Andrew Lloyd Webber/);
  assert.equal((html.match(/creator=webber&amp;type=music/g) ?? []).length, 2);
  assert.equal(renderToStaticMarkup(createElement(MusicCreatorDetailsFacts, { isMusicWork: true })), "");
});
