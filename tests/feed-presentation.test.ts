import "./fixtures/server-runtime";
import type { EditorialCollectionGroupItem } from "../src/db/queries/editorial-collections";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeedEventDescription } from "../src/app/feed/event-description";
import { FeedDayGroups } from "../src/app/feed/day-groups";
import { ArchiveFeed } from "../src/app/main/archive-feed";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { describeFeedEvent, formatFeedEventDate, groupFeedItemsByDay } from "../src/app/feed/presentation";
import type { FeedItem } from "../src/lib/feed/model";

test("feed descriptions use user-facing scores, authors and neutral editorial fallbacks", () => {
  const base = { actorName: "Антон", score: 80, reviewTitle: "Рецензия" } as FeedItem;
  assert.equal(describeFeedEvent({ ...base, kind: "rating" }), "Антон поставил оценку");
  assert.equal(describeFeedEvent({ ...base, kind: "achievement" }), "Антон получил ачивку");
  assert.equal(describeFeedEvent({ ...base, kind: "wanted" }), "Антон добавил в желаемое");
  assert.equal(describeFeedEvent({ ...base, kind: "tier-list" }), "Антон опубликовал тир-лист");
  assert.equal(describeFeedEvent({ ...base, actorName: null, kind: "tier-list" }), "Опубликован тир-лист");
  assert.equal(describeFeedEvent({ ...base, kind: "media" }), "Антон добавил запись");
  assert.equal(describeFeedEvent({ ...base, actorName: null, kind: "media" }), "В архив добавлена запись");
  assert.equal(describeFeedEvent({ ...base, actorName: null, kind: "series" }), "В архив добавлена новая серия");
  assert.equal(describeFeedEvent({ ...base, kind: "review" }), "Антон добавил рецензию");
  assert.equal(describeFeedEvent({ ...base, kind: "collection" }), "Антон опубликовал подборку");
  assert.equal(describeFeedEvent({ ...base, actorName: null, kind: "collection" }), "Редакция добавила новую подборку");
  assert.match(formatFeedEventDate("2026-11-07T23:00:00.000000Z"), /8 ноября/);
});

test("feed page is dynamic, uses current access settings and exposes its navigation entry", () => {
  const page = readFileSync("src/app/feed/page.tsx", "utf8");
  assert.match(page, /dynamic = "force-dynamic"/);
  assert.match(page, /getPublicSiteHeaderState/);
  assert.match(page, /getEffectiveMediaTypeOptions\(header.author\?\.id\)/);
  assert.match(page, /type.isEnabled/);
  assert.match(page, /parseFeedCursor/);
  assert.match(page, /query.before !== undefined && query.after !== undefined/);
  assert.match(page, /prefetch=\{false\}/);
  assert.match(page, /К последним событиям/);
  assert.match(page, /К первым событиям/);
  assert.match(page, /ChevronFirst/);
  assert.match(page, /ChevronLast/);
  assert.match(page, /type="button" disabled/);
  assert.match(readFileSync("src/app/feed/event-card.tsx", "utf8"), /break-words/);
  const header = readFileSync("src/components/archive/public-site-header.tsx", "utf8");
  assert.match(header, /href[:=]\s*["']\/feed["']/);
});

test("actor names link to accessible profiles and remain escaped text otherwise", () => {
  const item = { kind: "rating", actorName: "Друг <Антон>", actorId: 42, score: 80 } as FeedItem;
  const html = renderToStaticMarkup(createElement(FeedEventDescription, { item }));
  assert.match(html, /href="\/users\/42"/);
  assert.match(html, /Друг &lt;Антон&gt;/);
  assert.doesNotMatch(html, /Ваш друг/);
  assert.doesNotMatch(html, /Пользователь/);
  const privateProfile = renderToStaticMarkup(createElement(FeedEventDescription, { item: { ...item, actorId: null } }));
  assert.doesNotMatch(privateProfile, /<a/);
});

test("feed groups the current page by Moscow date, preserves event order and displays the date only once per group", () => {
  const items: FeedItem[] = ["2026-11-07T23:00:00.000000Z", "2026-11-07T21:00:00.000000Z", "2026-11-07T20:59:00.000000Z"].map((at, index) => ({
    key: `media-${index}`, kind: "media", cursor: { at, kind: 1, id: index + 1 },
    href: `/media/entry-${index}`, title: `Запись ${index}`, imageUrl: null,
    actorName: "Антон", actorId: 42, actorIsFriend: false, score: null, partLabel: null, reviewTitle: null,
  }));
  const groups = groupFeedItemsByDay(items);
  assert.deepEqual(groups.map(group => group.day), ["2026-11-08", "2026-11-07"]);
  assert.deepEqual(groups[0].items.map(item => item.key), ["media-0", "media-1"]);
  assert.deepEqual(groupFeedItemsByDay([]), []);
  const html = renderToStaticMarkup(createElement(FeedDayGroups, { items }));
  assert.equal((html.match(/<time\b/g) ?? []).length, 2);
  assert.equal((html.match(/<li\b/g) ?? []).length, 3);
  assert.match(html, /8 ноября/);
  assert.match(html, /href="\/users\/42"/);
  assert.doesNotMatch(html, /23:00|21:00|20:59/);
});

test("activity selector resets the cursor and pagination preserves its server filter", () => {
  const page = readFileSync("src/app/feed/page.tsx", "utf8");
  assert.match(page, /header\.author \? \([\s\S]*<FeedActivityFilter/);
  assert.match(page, /grid grid-cols-1 items-baseline gap-x-3 gap-y-2 pb-4 sm:grid-cols-\[minmax\(0,1fr\)_12rem\]/);
  assert.match(page, /<p className="text-sm text-stone-600 sm:col-start-1">Хроника событий архива<\/p>[\s\S]*sm:col-start-2 sm:row-start-1/);
  const filter = readFileSync("src/app/feed/activity-filter.tsx", "utf8");
  assert.match(filter, /<ArchiveSelect/);
  assert.match(filter, /className="w-full min-w-0 sm:w-48"/);
  assert.match(filter, /indent: true/);
  assert.match(filter, /value: "friends", label: "Друзья"/);
  assert.match(filter, /Вся активность/);
  assert.match(filter, /\/feed\?friend=/);
  assert.match(page, /getFeedPage\(\{ groupMedia: true, friendsOnly,/);
  assert.match(page, /\/feed\?friends=1/);
  assert.match(page, /pageHref\("after", page.newer\)/);
  assert.match(page, /pageHref\("before", page.older\)/);
  assert.match(page, /href: page.newer \? startHref : null/);
});

test("an author event shows the nickname with a singular verb and profile link", () => {
  const item = { kind: "media", actorName: "Антон", actorId: 42 } as FeedItem;
  assert.equal(describeFeedEvent(item), "Антон добавил запись");
  const html = renderToStaticMarkup(createElement(FeedEventDescription, { item }));
  assert.match(html, /href="\/users\/42"/);
  assert.match(html, /Антон<\/span><\/a>[\s\S]*Добавил запись/);
});

test("friend activity uses the same singular verbs as other archive events", () => {
  const item = { actorName: "Антон", actorId: 42, actorIsFriend: true } as FeedItem;
  for (const [kind, action] of [["media", "запись"], ["series", "новую серию"], ["review", "рецензию"]] as const) {
    assert.equal(describeFeedEvent({ ...item, kind }), `Антон добавил ${action}`);
  }
});

test("rating events display the compact score beside their description", () => {
  const item = { kind: "rating", actorName: "Антон", actorId: 42, score: 80 } as FeedItem;
  const html = renderToStaticMarkup(createElement(FeedEventDescription, { item }));
  assert.match(html, /Поставил оценку/);
  assert.match(html, /inline-flex align-middle/);
  assert.match(html, /aria-label="Оценка автора: 8"/);
  assert.match(html, /size-6/);
});

test("feed displays event metadata even when no interactive tile was loaded", () => {
  const item = { key: "media-1", kind: "media", cursor: { at: "2026-11-07T00:00:00.000000Z", kind: 1, id: 1 }, href: "/media/test", title: "Запись", mediaTypeName: "Фильм", releaseYear: 1999, imageUrl: null, actorName: null, actorId: null, actorIsFriend: false, score: null, partLabel: null, reviewTitle: null } as FeedItem;
  const html = renderToStaticMarkup(createElement(FeedDayGroups, { items: [item] }));
  assert.match(html, /Фильм · 1999/);
  assert.match(html, /mt-auto pt-2/);
});


test("grouped additions show one action and start on the latest cover", () => {
  const oldest = {
    key: "media-1", kind: "media", cursor: { at: "2026-11-07T08:00:00.000000Z", kind: 1, id: 1 },
    title: "Утренняя запись", href: "/media/early", actorName: "Антон", actorId: 42,
  } as FeedItem;
  const latest = { ...oldest, key: "media-2", title: "Вечерняя запись", href: "/media/late" };
  const group = { ...oldest, groupedMedia: [latest, oldest] };
  assert.equal(describeFeedEvent(group), "Антон добавил 2 записи");
  assert.equal(describeFeedEvent({ ...group, kind: "wanted" }), "Антон добавил 2 записи в желаемое");
  assert.equal(describeFeedEvent({ ...group, groupedMedia: Array(5).fill(latest) }), "Антон добавил 5 записей");
  const views = [
    createElement(FeedDayGroups, { items: [group] }),
    createElement(ArchiveFeed, { items: [group], tiles: [], currentAuthor: null }),
  ];
  for (const view of views) {
    const html = renderToStaticMarkup(view);
    assert.equal((html.match(/добавил/gi) ?? []).length, 1);
    assert.ok(html.includes('href="/media/late"'));
    assert.ok(!html.includes('href="/media/early"'));
    assert.match(html, /Более ранняя запись/);
  }
});

test("wanted actions link to the event author's list, including grouped actions and own events", () => {
  const item = { key: "wanted-1", kind: "wanted", cursor: { at: "2026-12-06T12:00:00.000000Z", kind: 6, id: 1 }, href: "/media/example", title: "Запись", imageUrl: null, actorName: "Автор", actorId: 42, score: null, partLabel: null, reviewTitle: null } satisfies FeedItem;
  for (const grouped of [false, true]) {
    const event = grouped ? { ...item, groupedMedia: [item, { ...item, key: "wanted-2" }] } : item;
    const other = renderToStaticMarkup(createElement(FeedEventDescription, { item: event, currentAuthorId: 7 }));
    assert.match(other, /href="\/archive\?wantedBy=42"[^>]*>желаемое<\/a>/);
    const own = renderToStaticMarkup(createElement(FeedEventDescription, { item: event, currentAuthorId: 42 }));
    assert.match(own, /href="\/archive\?mine=wanted"[^>]*>желаемое<\/a>/);
  }
  const anonymous = renderToStaticMarkup(createElement(FeedEventDescription, { item: { ...item, actorId: null } }));
  assert.doesNotMatch(anonymous, /\/wanted|mine=wanted/);
});

test("collection events use the same full-size cover card as other feed tiles", () => {
  const item = {
    key: "collection-1", kind: "collection", cursor: { at: "2026-12-20T00:00:00.000000Z", kind: 4, id: 1 },
    href: "/collections/demo", title: "Тест подборка", imageUrl: "/collection-images/demo.webp",
    actorName: "Антон", actorId: 42, actorIsFriend: false, score: null, partLabel: null, reviewTitle: null,
  } as FeedItem;
  for (const view of [
    createElement(FeedDayGroups, { items: [item] }),
    createElement(ArchiveFeed, { items: [item], tiles: [], currentAuthor: null }),
  ]) {
    const html = renderToStaticMarkup(view);
    assert.ok(html.includes('href="/collections/demo"'));
    assert.match(html, /aspect-\[2\/3\] overflow-hidden/);
    assert.doesNotMatch(html, /w-\[calc\(var\(--feed-card-width,8rem\)\/2\)\]/);
    assert.doesNotMatch(html, /col-span-2/);
  }
});

test("review tiles link to the review in both the feed and the homepage widget", () => {
  const items = [{
    key: "review-42", kind: "review", mediaItemId: 7, href: "/reviews/42", title: "Запись",
    cursor: { at: "2026-11-07T08:00:00.000000Z", kind: 3, id: 42 },
    actorName: null, actorId: null, imageUrl: null, score: null, partLabel: null, reviewTitle: "Рецензия",
  } satisfies FeedItem];
  const tiles = [{ mediaItemId: 7, currentAuthorStatus: null,
    item: { code: "example", title: "Запись", mediaTypeName: "Фильм", currentAuthorScore: null },
  } as EditorialCollectionGroupItem];
  for (const view of [
    createElement(FeedDayGroups, { items, tiles }),
    createElement(ArchiveFeed, { items, tiles, currentAuthor: null }),
  ]) {
    const html = renderToStaticMarkup(view);
    assert.ok(html.includes('href="/reviews/42"'));
    assert.ok(!html.includes('href="/media/example"'));
  }
});
