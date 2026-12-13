import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";

// Only a disposable PostgreSQL supplied explicitly by the test runner.
const databaseUrl = process.env.AUTHOR_WANTED_TEST_DATABASE_URL;
test("profile wanted reads preserve access, latest order, filters and pagination", { skip: !databaseUrl }, async t => {
  const schema = `author_wanted_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(databaseUrl!); url.searchParams.set("options", `-c search_path=${schema},public`);
  const client = postgres(url.toString(), { max: 1, onnotice() {} });
  const previous = process.env.DATABASE_URL;
  let appDb: typeof import("../src/db") | undefined;
  try {
    await client.unsafe(`create schema ${schema}`);
    await client.unsafe(`
      create table authors(id integer primary key,name text,is_discoverable boolean default true,is_system boolean default false,
        avatar_object_key text,blocked_at timestamptz,merged_into_author_id integer);
      insert into authors(id,name) values(1,'Владелец'),(2,'Друг'),(3,'Посторонний');
      create table author_friendships(first_author_id integer,second_author_id integer,requested_by_author_id integer,status text);
      insert into author_friendships values(1,2,1,'accepted');
      create table media_items(id integer primary key,media_type text,publication_status text);
      insert into media_items values(1,'game','published'),(2,'game','published'),(3,'game','private'),(4,'film','published'),(5,'game','draft'),(6,'game','published');
      create table author_media_statuses(id integer primary key,author_id integer,media_item_id integer,status text,updated_at timestamptz,
        unique(author_id,media_item_id));
      create index author_media_statuses_author_updated_id_idx on author_media_statuses(author_id,updated_at desc,id desc);
      create index author_media_statuses_author_status_idx on author_media_statuses(author_id,status);
      insert into author_media_statuses values(1,1,1,'wanted','2026-01-01'),(2,1,2,'wanted','2026-01-02'),
        (3,1,3,'wanted','2026-01-05'),(4,1,4,'wanted','2026-01-04'),(5,1,5,'wanted','2026-01-06'),
        (6,2,6,'wanted','2026-01-07'),(7,1,6,'wanted','2026-01-02');
      create table ratings(id integer primary key,author_id integer,media_item_id integer);
      create index ratings_author_media_idx on ratings(author_id,media_item_id);
      analyze media_items; analyze author_media_statuses;
    `);
    process.env.DATABASE_URL = url.toString(); appDb = await import("../src/db");
    const { getRecentAuthorWantedItems } = await import("../src/db/queries/author-wanted");
    const { getCatalogMediaTypeCounts } = await import("../src/db/queries/media-items");
    const { getPublicUserProfile } = await import("../src/db/queries/friends");
    await t.test("self, friends and admins retain access; guests and strangers do not gain it", async () => {
      assert.equal((await getPublicUserProfile(1,1))?.canViewJournal, true);
      assert.equal((await getPublicUserProfile(1,2))?.canViewJournal, true);
      assert.equal((await getPublicUserProfile(1,3,true))?.canViewJournal, true);
      assert.equal((await getPublicUserProfile(1,3))?.canViewJournal, false);
      assert.equal((await getPublicUserProfile(1))?.canViewJournal, false);
      await client`update authors set is_discoverable=false where id=1`;
      assert.equal(await getPublicUserProfile(1,3), null);
      assert.equal((await getPublicUserProfile(1,2))?.canViewJournal, true);
    });
    await t.test("latest wanted excludes inaccessible types, unpublished records and other authors", async () => {
      assert.deepEqual((await getRecentAuthorWantedItems(1,["game"])).map(row => row.mediaItemId), [6,2,1]);
      assert.deepEqual((await getRecentAuthorWantedItems(1,["game","film"])).map(row => row.mediaItemId), [4,6,2,1]);
      assert.deepEqual(await getRecentAuthorWantedItems(1,[]), []);
      assert.deepEqual(await getRecentAuthorWantedItems(3,["game"]), []);
    });
    const catalogInput = { authorRatingFilter: "wanted" as const, currentAuthorId: 2, wantedByAuthorId: 1,
      enabledMediaTypeCodes: ["game"], searchQuery: "", yearFilter: null, yearMode: "release" as const };
    await t.test("the shared archive selects the target author's wanted records rather than the viewer's", async () => {
      assert.deepEqual(await getCatalogMediaTypeCounts(catalogInput), [{ mediaType: "game", count: 3 }]);
      const bothTypes = await getCatalogMediaTypeCounts({ ...catalogInput, enabledMediaTypeCodes: ["game","film"] });
      assert.deepEqual(Object.fromEntries(bothTypes.map(row => [row.mediaType,row.count])), { film: 1, game: 3 });
      await client`delete from author_media_statuses where id=7`;
      assert.deepEqual(await getCatalogMediaTypeCounts(catalogInput), [{ mediaType: "game", count: 2 }]);
      assert.deepEqual(await getCatalogMediaTypeCounts({ ...catalogInput, wantedByAuthorId: 3 }), []);
      assert.deepEqual(await getCatalogMediaTypeCounts({ ...catalogInput, enabledMediaTypeCodes: [] }), []);
    });
    await t.test("without my rating includes wanted records but excludes rated records", async () => {
      await client`insert into ratings values(1,1,1)`;
      try {
        const input = { ...catalogInput, currentAuthorId: 1, wantedByAuthorId: undefined, authorRatingFilter: "unmarked" as const };
        assert.deepEqual(await getCatalogMediaTypeCounts(input), [{ mediaType: "game", count: 2 }]);
        assert.deepEqual(await getCatalogMediaTypeCounts({ ...input, authorRatingFilter: "rated" }), [{ mediaType: "game", count: 1 }]);
      } finally { await client`delete from ratings`; }
    });
    await t.test("wanted preview is one bounded query and the shared archive reuses its filter", async () => {
      const connection = appDb!.getDbClient(); const original = connection.unsafe;
      const captured: { sql: string; params: unknown[] }[] = [];
      connection.unsafe = ((...args: Parameters<typeof original>) => {
        captured.push({ sql: String(args[0]), params: (args[1] ?? []) as unknown[] }); return original.apply(connection,args);
      }) as typeof original;
      try {
        await getRecentAuthorWantedItems(1,["game"],8); assert.equal(captured.length,1);
        assert.match(captured[0].sql,/order by "author_media_statuses"\."updated_at" desc, "author_media_statuses"\."id" desc limit/);
        await getCatalogMediaTypeCounts(catalogInput); assert.equal(captured.length,2);
      } finally { connection.unsafe = original; }
      for (const query of captured) {
        const [row] = await client.unsafe("explain(analyze,buffers,format json) " + query.sql,query.params as never);
        const plan = row["QUERY PLAN"][0];
        assert.ok(plan.Plan);
        t.diagnostic(JSON.stringify({ operation: /count\(\*\)/.test(query.sql) ? "count" : "latest wanted", milliseconds: plan["Execution Time"], plan: plan.Plan }));
      }
    });
  } finally {
    if (appDb) await appDb.getDbClient().end({ timeout: 2 });
    if (previous === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previous;
    await client.unsafe(`drop schema if exists ${schema} cascade`); await client.end();
  }
});
