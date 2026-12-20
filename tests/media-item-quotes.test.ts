import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import postgres from "postgres";
import { chooseEffect } from "../src/lib/seasonal-skins/snowflake";
import { nextHistory } from "../src/components/seasonal-skins/new-year/effects";
import { parseQuote } from "../src/lib/media/quotes";

test("quote limits, trimming and optional attribution", () => {
  const data = new FormData();
  const parse = (text: string, attribution = "") => {
    data.set("text", text);
    data.set("attribution", attribution);
    return parseQuote(data);
  };
  assert.equal(parse("   "), null);
  assert.deepEqual(parse(" а\r\nб ", "  "), { text: "а\nб", attribution: null });
  assert.ok(parse("я".repeat(200), "а".repeat(50)));
  assert.equal(parse("я".repeat(201)), null);
  assert.equal(parse("я", "а".repeat(51)), null);
});

test("snowflake effect weights and quote rounds", () => {
  for (const eligible of [true, false]) {
    assert.equal(chooseEffect(0, eligible), "fireworks");
    assert.equal(chooseEffect(0.599, eligible), "fireworks");
    assert.equal(chooseEffect(0.6, eligible), "postcard");
    assert.equal(chooseEffect(0.949, eligible), "postcard");
    assert.equal(chooseEffect(0.95, eligible), eligible ? "bonus" : "fireworks");
    assert.equal(chooseEffect(0.999, eligible), eligible ? "bonus" : "fireworks");
  }
  assert.deepEqual(nextHistory([1, 2], 3), [1, 2, 3]);
  assert.deepEqual(nextHistory([1, 2], 1), [1]);
});

const testUrl = process.env.QUOTE_TEST_DATABASE_URL;
test("quote ownership, cascade, guest access and public tag membership", { skip: !testUrl }, async () => {
  const schema = `quotes_${process.pid}_${Date.now()}`;
  const url = new URL(testUrl!);
  url.searchParams.set("options", `-c search_path=${schema},public`);
  const client = postgres(url.toString(), { max: 1, onnotice: () => {} });
  const previousUrl = process.env.DATABASE_URL;
  let closeApp: (() => Promise<void>) | undefined;
  try {
    await client.unsafe(`create schema ${schema}`);
    for (const name of (await readdir("drizzle")).filter(name => /^\d+.*\.sql$/.test(name)).sort()) {
      const migration = (await readFile(`drizzle/${name}`, "utf8"))
        .replaceAll('"wikidata"', `"${schema}_wikidata"`).replaceAll('"public".', `"${schema}".`).replaceAll(/\bpublic\./g, `${schema}.`);
      await client.begin(async tx => { await tx.unsafe(migration); });
    }
    process.env.DATABASE_URL = url.toString();
    const q = await import("../src/db/queries/media-item-quotes");
    const { getDbClient } = await import("../src/db");
    closeApp = () => getDbClient().end({ timeout: 2 });
    const [type] = await client`select code from media_types where is_publicly_available and is_available_to_guests limit 1`;
    const [item, hidden] = await client`insert into media_items(code,title,media_type,publication_status)
      values ('visible','Запись',${type.code},'published'),('hidden','Скрытая',${type.code},'private') returning id`;
    const input = { text: "Раз", attribution: null };
    await q.createMediaItemQuote(hidden.id, input);
    assert.equal(await q.getRandomPublicQuote(), null);
    const first = await q.createMediaItemQuote(item.id, input);
    const second = await q.createMediaItemQuote(item.id, { text: "Два", attribution: "Автор" });
    assert.deepEqual(await q.getMediaItemQuotes(item.id), [first, second]);
    assert.equal(await q.updateMediaItemQuote(hidden.id, first.id, input), null);
    assert.equal(await q.deleteMediaItemQuote(hidden.id, second.id), null);
    await q.deleteMediaItemQuote(item.id, second.id);
    await q.updateMediaItemQuote(item.id, first.id, { ...input, text: "Три" });
    assert.equal((await q.getRandomPublicQuote())?.text, "Три");
    const [tag] = await client`insert into tags(code,title) values('snow','Снег') returning id`;
    const [profile] = await client`insert into author_access_profiles(code,name) values('quotes','Quotes') returning id`;
    const [author] = await client`insert into authors(code,name,access_profile_id) values('reader','Reader',${profile.id}) returning id`;
    const random = () => q.getRandomPublicQuote({ tagCode: "snow" });
    await client`insert into media_item_tags(media_item_id,tag_id,author_id) values(${item.id},${tag.id},${author.id})`;
    assert.equal(await random(), null);
    await client`insert into authors(code,name,access_profile_id,is_system) values('editor','Editor',${profile.id},true)`;
    await client`insert into media_item_tags(media_item_id,tag_id,author_id)
      select ${item.id},${tag.id},id from authors where is_system limit 1`;
    assert.equal((await random())?.id, first.id);
    assert.equal(await q.getRandomPublicQuote({ tagCode: "missing" }), null);
    const { getNewYearQuoteTags, saveSeasonalSkinSettings } = await import("../src/db/queries/seasonal-skins");
    const [admin] = await client`insert into admin_users(login,password_hash) values('editor','unused') returning id`;
    const settings = { skinId: "new-year", enabled: true, startsAt: null, endsAt: null };
    const [other] = await client`insert into tags(code,title) values('ice','Лёд') returning id`;
    assert.equal(await saveSeasonalSkinSettings(admin.id, settings, [tag.id, other.id]), true);
    const tagIds = (await getNewYearQuoteTags()).map(t => t.id);
    assert.deepEqual(new Set(tagIds), new Set([tag.id, other.id]));
    assert.equal(await q.getRandomPublicQuote({ tagIds: [] }), null);
    assert.equal(await q.getRandomPublicQuote({ tagIds: [other.id] }), null);
    assert.equal((await q.getRandomPublicQuote({ tagIds }))?.id, first.id);
    const third = await q.createMediaItemQuote(item.id, input);
    assert.equal(await q.getRandomPublicQuote({ tagIds, excludeCode: "visible", seenIds: [first.id, third.id] }), null);
    assert.equal((await q.getRandomPublicQuote({ tagIds, excludeCode: "another" }))?.code, "visible");
    assert.equal((await q.getRandomPublicQuote({ tagIds, seenIds: [first.id] }))?.id, third.id);
    assert.equal((await q.getRandomPublicQuote({ tagIds, seenIds: [first.id, third.id] }))?.id, first.id);
    await client`delete from tags where id=${other.id}`;
    assert.equal((await getNewYearQuoteTags()).length, 1);
    assert.equal(await saveSeasonalSkinSettings(admin.id, settings, [other.id]), false);
    assert.equal((await getNewYearQuoteTags()).length, 1);
    assert.equal(await saveSeasonalSkinSettings(admin.id, settings, []), true);
    assert.deepEqual(await getNewYearQuoteTags(), []);
    await client`update media_types set is_available_to_guests=false where code=${type.code}`;
    assert.equal(await random(), null);
    await client`delete from media_items where id=${item.id}`;
    assert.deepEqual(await q.getMediaItemQuotes(item.id), []);
  } finally {
    await closeApp?.();
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
    await client.unsafe(`drop schema if exists ${schema}, ${schema}_wikidata cascade`);
    await client.end();
  }
});
