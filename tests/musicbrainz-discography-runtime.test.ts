import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import vm from "node:vm";
import postgres from "postgres";
import ts from "typescript";

// Explicit disposable provider-schema database only; never uses DATABASE_URL or the catalog DSN.
const databaseUrl = process.env.MUSICBRAINZ_DISCOGRAPHY_TEST_DATABASE_URL;

test("archive discography filtering precedes date/MBID pagination and preserves eligible mixed-status groups", { skip: !databaseUrl }, async () => {
  const sql = postgres(databaseUrl!, { max: 1, onnotice() {} });
  const require = createRequire(import.meta.url);
  const sandboxModule = { exports: {} as typeof import("../src/lib/providers/musicbrainz-sql") };
  const source = ts.transpileModule(readFileSync("src/lib/providers/musicbrainz-sql.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { module: sandboxModule, exports: sandboxModule.exports, console, require(name: string) {
    if (name === "server-only") return {};
    if (name === "./musicbrainz") return { getMusicBrainzClient: async () => ({ client: sql }) };
    if (name.startsWith("@/")) return require(`../src/${name.slice(2)}`);
    if (name.startsWith("./")) return require(`../src/lib/providers/${name.slice(2)}`);
    return require(name);
  } });
  const artist = randomUUID();
  const groupIds: string[] = [];
  try {
    await sql`INSERT INTO artists(id,name) VALUES(${artist}::uuid,'Discography test')`;
    // 60 early unofficial rows would consume an entire page if filtering happened after LIMIT.
    const groups = Array.from({ length: 183 }, (_, index) => ({
      id: randomUUID(), name: `Fixture ${index}`, date: index < 60 ? "1900" : index === 60 ? "2000" : index === 61 ? "2000-02" : index < 178 ? "2001-01-01" : null,
      primary: index < 120 ? ["Album", "EP", "Single", "Broadcast", null][index % 5] : ["Album", "EP", "Single"][index % 3],
      secondary: index < 120 ? [["Live"], ["Compilation"], ["Soundtrack"], ["Remix"], []][index % 5] : [],
      official: index < 60 ? (index % 2 ? false : null) : true,
    }));
    groupIds.push(...groups.map(group => group.id));
    for (const group of groups) {
      await sql`INSERT INTO release_groups(id,name,first_release_date,has_official_release,statuses,primary_type,secondary_types) VALUES(${group.id}::uuid,${group.name},${group.date},${group.official},ARRAY['Official','Bootleg'],${group.primary},${group.secondary})`;
      await sql`INSERT INTO release_group_artists(release_group_id,artist_id,position) VALUES(${group.id}::uuid,${artist}::uuid,0)`;
    }
    // A duplicated artist credit must not duplicate a release group in the page.
    await sql`INSERT INTO release_group_artists(release_group_id,artist_id,position) VALUES(${groups[120].id}::uuid,${artist}::uuid,1)`;
    await sql`INSERT INTO release_group_details(release_group_id,release_mbid,release_status,formats) VALUES(${groups[120].id}::uuid,${randomUUID()}::uuid,'Bootleg',ARRAY['CD'])`;
    const expected = groups.filter(group => group.official && ["Album", "EP", "Single"].includes(group.primary!) && group.secondary.length === 0).sort((a, b) => (a.date === b.date ? 0 : a.date === null ? 1 : b.date === null ? -1 : a.date.localeCompare(b.date)) || a.id.localeCompare(b.id)).map(group => group.id);
    const actual: string[] = [];
    let cursor: { date: string | null; id: string } | undefined;
    const sizes: number[] = [];
    for (let page = 0; page < 5; page++) {
      const result = await sandboxModule.exports.getMusicBrainzArtistAlbums(artist, { officialOnly: true, cursor });
      sizes.push(result.albums.length);
      actual.push(...result.albums.map(album => album.id));
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    for (const pageCursor of [undefined, { date: groups[170].date, id: groups[170].id }]) {
      const [explain] = await sql.unsafe(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sandboxModule.exports.MUSICBRAINZ_ARTIST_ALBUMS_SQL}`,
        [artist, Boolean(pageCursor), pageCursor?.date ?? null, pageCursor?.id ?? artist, true]);
      const plan = explain["QUERY PLAN"][0];
      assert.ok(plan.Plan);
      console.log(JSON.stringify({ plan: pageCursor ? "next-page" : "first-page", fixtureGroups: groups.length, executionMs: plan["Execution Time"] }));
    }
    assert.deepEqual(sizes, [50, 13]);
    assert.deepEqual(actual, expected);
    assert.equal(new Set(actual).size, actual.length);
    const mixed = await sql.unsafe(sandboxModule.exports.MUSICBRAINZ_ARTIST_ALBUMS_SQL, [artist, false, null, artist, true]);
    assert.ok(mixed.every(row => row.has_official_release === true && ["Album", "EP", "Single"].includes(row.primary_type) && row.secondary_types.length === 0));
    // Exercise the NULL-date cursor branch independently, beyond the first NULL row.
    const nullDates = expected.filter(id => groups.find(group => group.id === id)!.date === null);
    const afterNull = await sandboxModule.exports.getMusicBrainzArtistAlbums(artist, { officialOnly: true, cursor: { date: null, id: nullDates[1] } });
    assert.deepEqual([...afterNull.albums.map(album => album.id)], nullDates.slice(2));
    const unfiltered = await sandboxModule.exports.getMusicBrainzArtistAlbums(artist);
    assert.equal(unfiltered.albums.length, 50);
    assert.ok(unfiltered.albums.every(album => album.first_release_date === "1900"));
    const mixedPage = await sandboxModule.exports.getMusicBrainzArtistAlbums(artist, { officialOnly: true });
    // Details may select a bootleg edition; membership is decided by the RG flag.
    const mixedId = groups[120].id;
    const mixedAll = [...mixedPage.albums, ...(await sandboxModule.exports.getMusicBrainzArtistAlbums(artist, { officialOnly: true, cursor: mixedPage.nextCursor! })).albums];
    assert.equal(mixedAll.find(album => album.id === mixedId)?.release_status, "Bootleg");
  } finally {
    if (groupIds.length) {
      await sql`DELETE FROM release_group_details WHERE release_group_id IN ${sql(groupIds)}`;
      await sql`DELETE FROM release_group_artists WHERE release_group_id IN ${sql(groupIds)}`;
      await sql`DELETE FROM release_groups WHERE id IN ${sql(groupIds)}`;
    }
    await sql`DELETE FROM artists WHERE id=${artist}::uuid`;
    await sql.end();
  }
});
