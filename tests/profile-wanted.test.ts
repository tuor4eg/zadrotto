import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecentWantedShowcase } from "../src/components/author/recent-wanted-showcase";
import { ArchiveWantedAuthorContext } from "../src/app/archive/archive-wanted-author-context";
import { getAuthorWantedHref, MY_WANTED_HREF } from "../src/lib/authors/wanted";

test("own wanted links use the archive filter and another profile use the same archive with their respective filters", () => {
  assert.equal(getAuthorWantedHref(42, true), "/archive?mine=wanted");
  assert.equal(getAuthorWantedHref(42, false), "/archive?wantedBy=42");
  const menu = readFileSync("src/components/archive/author-avatar-menu.tsx", "utf8");
  assert.match(menu, /href: MY_WANTED_HREF, label: "Желаемое"/);
});
test("wanted preview preserves a usable all link when the list is empty", () => {
  for (const isSelf of [true, false]) {
    const href = getAuthorWantedHref(42, isSelf);
    const html = renderToStaticMarkup(createElement(RecentWantedShowcase, { items: [], allHref: href }));
    assert.match(html, /Желаемое/);
    assert.match(html, /Пока нет записей в желаемом/);
    assert.ok(html.includes(`href="${href.replaceAll("&", "&amp;")}"`));
    assert.match(html, /Смотреть всё/);
  }
});
test("wanted preview links the latest records without exposing profile mutation controls", () => {
  const items = [2, 1].map(id => ({
    href: `/media/wanted-${id}`, key: id,
    item: { id, code: `wanted-${id}`, title: `Запись ${id}`, mediaType: "game", mediaTypeName: "Игра", coverUrl: null, coverThumbUrl: null, mediaCarrierCode: null, averageScore: null, ratingsCount: 0, releaseYear: null },
  }));
  const html = renderToStaticMarkup(createElement(RecentWantedShowcase, { items, allHref: MY_WANTED_HREF }));
  assert.ok(html.indexOf('href="/media/wanted-2"') < html.indexOf('href="/media/wanted-1"'));
  assert.doesNotMatch(html, /<button/);
});
test("profile and complete wanted list apply journal and media-type access before reading personal data", () => {
  const profile = readFileSync("src/app/users/[id]/page.tsx", "utf8");
  assert.match(profile, /if \(!profile\.canViewJournal\) return \{ mediaTypes: \[\], statistics: null, wanted: \[\] \}/);
  assert.match(profile, /getRecentAuthorWantedItems\(profile\.id, codes\)/);
  assert.match(profile, /grid items-stretch gap-3 lg:grid-cols-2[\s\S]*RecentAchievementShowcase[\s\S]*RecentWantedShowcase/);
  const page = readFileSync("src/app/archive/page.tsx", "utf8");
  const guard = page.indexOf('if (requestedWantedByAuthorId && !requestedWantedProfile?.canViewJournal) notFound()');
  assert.ok(guard >= 0 && guard < page.indexOf('getCatalogMediaItems({'));
  assert.match(page, /viewerMediaTypes\.filter\(row => wantedEnabledCodes\.has\(row\.code\)\)/);
  assert.match(page, /wantedMediaTypes\.filter\(row => row\.isEnabled\)/);
  assert.match(page, /wantedByAuthorId,/);
  assert.equal(existsSync("src/app/users/[id]/wanted/page.tsx"), false);
  const redirects = readFileSync("next.config.ts", "utf8");
  assert.match(redirects, /source: "\/users\/:id\/wanted",\s*destination: "\/archive\?wantedBy=:id"/);
});

test("own wanted uses the same resettable archive context and is absent from the personal filter menu", () => {
  const html = renderToStaticMarkup(createElement(ArchiveWantedAuthorContext, {
    profile: { id: 42, name: "Автор", avatarObjectKey: null }, clearHref: "/archive", isSelf: true,
  }));
  assert.match(html, /Моё желаемое/);
  assert.ok((html.match(/<a[^>]*>/g) ?? []).some(link => link.includes('href="/archive"') && link.includes('aria-label="Сбросить желаемое пользователя"')));
  const archive = readFileSync("src/app/archive/page.tsx", "utf8");
  assert.match(archive, /wantedContextProfile = wantedProfile \?\? \(!ratedByAuthorId && authorRatingFilter === "wanted" \? currentAuthor : null\)/);
  assert.match(archive, /if \(params\.mine === "wanted"\) next\.delete\("mine"\)/);
  const controls = readFileSync("src/app/catalog-header-controls.tsx", "utf8");
  assert.match(controls, /rated: "С моей оценкой"/);
  assert.match(controls, /unmarked: "Без моей оценки"/);
  assert.match(controls, /Object\.entries\(AUTHOR_RATING_FILTER_LABELS\)\.filter\(\(\[value\]\) => value !== "wanted"\)/);
});
