import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import test from "node:test";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { generateEntityCode } from "../src/lib/common/generated-code";

test("import code migration preserves identity, references and old URL access", { skip: !process.env.IMPORT_CODES_TEST_DATABASE_URL, timeout: 120000 }, async () => {
  const name = `import_codes_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(process.env.IMPORT_CODES_TEST_DATABASE_URL!);
  const admin = postgres(url.toString(), { max: 1, onnotice: () => {} });
  url.pathname = `/${name}`;
  let client: ReturnType<typeof postgres> | undefined;
  let closeApp: (() => Promise<void>) | undefined;
  const oldUrl = process.env.DATABASE_URL;
  try {
    await admin.unsafe(`create database "${name}"`);
    client = postgres(url.toString(), { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    const oldCode = "import-f1b8d4d3-767c-477f-b400-57051dbb4f7f-1872";
    await client`insert into media_items(id,code,title,media_type,publication_status,cover_url)
      values(80001,${oldCode},'Без лица','film','published','covers/original-import.jpg'),
      (80002,'film-manual-12345678','Вручную','film','published',null),
      (80003,'import-not-an-import','Не импорт','film','published',null)`;
    await client`insert into authors(id,code,name,access_profile_id) values(80001,'migration-author','Автор',2)`;
    await client`insert into ratings(media_item_id,author_id,score) values(80001,80001,80)`;
    const migration = readFileSync("drizzle/0039_imported_media_codes.sql", "utf8").split("--> statement-breakpoint").slice(2);
    for (const statement of migration) await client.unsafe(statement);
    const [item] = await client`select * from media_items where id=80001`;
    assert.match(item.code, /^film-bez-lica-[a-f0-9]{8}$/);
    assert.equal(item.legacy_import_code, oldCode);
    assert.equal(item.cover_url, "covers/original-import.jpg");
    assert.equal((await client`select score from ratings where media_item_id=80001`)[0].score, 80);
    assert.equal((await client`select code from media_items where id=80002`)[0].code, "film-manual-12345678");
    assert.equal((await client`select code from media_items where id=80003`)[0].code, "import-not-an-import");
    for (const title of ["Без лица", "Ёжик в тумане", "Щука, Юля и Жанна", "Amélie", "!!!", "а".repeat(60)]) {
      const [row] = await client`select pg_temp.import_media_slug(${title}) slug`;
      assert.equal(`film-${row.slug}-12345678`, generateEntityCode({ type: "film", name: title, uniqueId: "12345678" }));
    }
    for (const statement of migration) await client.unsafe(statement);
    assert.equal((await client`select code from media_items where id=80001`)[0].code, item.code);
    process.env.DATABASE_URL = url.toString();
    const { getDbClient } = await import("../src/db");
    closeApp = () => getDbClient().end();
    const { getMediaItemByCode, getPublicMediaItemMetadataByCode } = await import("../src/db/queries/media-items");
    assert.equal((await getMediaItemByCode(oldCode, ["film"]))?.code, item.code);
    assert.equal((await getPublicMediaItemMetadataByCode(oldCode, ["film"]))?.code, item.code);
    assert.equal(await getMediaItemByCode(oldCode, ["game"]), null);
    await client`update media_items set publication_status='private' where id=80001`;
    assert.equal(await getMediaItemByCode(oldCode, ["film"]), null);
    assert.equal(await getPublicMediaItemMetadataByCode(oldCode, ["film"]), null);
    await client`update media_items set publication_status='published' where id=80001`;
    const { getDemoHomeStatisticsMediaItems } = await import("../src/db/queries/demo-home-statistics");
    const metadata = await getDemoHomeStatisticsMediaItems([oldCode]);
    assert.equal(metadata[0].code, oldCode);
    assert.equal(metadata[0].canonicalCode, item.code);
    const { importDemoProfile } = await import("../src/db/operations/demo-profile-import");
    const { createEmptyDemoProfile } = await import("../src/lib/user-state/demo-profile");
    const profile = createEmptyDemoProfile();
    const updatedAt = new Date().toISOString();
    profile.ratings[oldCode] = { score: 70, updatedAt, experience: { experiencedAt: "2000-01-01", precision: "year" } };
    profile.ratings[item.code] = { score: 90, updatedAt, experience: { experiencedAt: "2020-01-01", precision: "year" } };
    const conflict = await importDemoProfile({ accessibleMediaTypeCodes: ["film"], authorId: 80001, profile });
    assert.equal(conflict.importedRatings, 0);
    await client`insert into authors(id,code,name,access_profile_id) values(80002,'migration-demo-author','Гость',2)`;
    const imported = await importDemoProfile({ accessibleMediaTypeCodes: ["film"], authorId: 80002, profile });
    assert.equal(imported.importedRatings, 1);
    assert.equal((await client`select score from ratings where media_item_id=80001 and author_id=80002`)[0].score, 90);
    assert.equal((await importDemoProfile({ accessibleMediaTypeCodes: ["film"], authorId: 80002, profile })).importedRatings, 0);
    const result = spawnSync(process.execPath, ["--import", "tsx", "--test", "tests/collection-import-apply-db.test.ts"], {
      env: { ...process.env, COLLECTION_IMPORT_TEST_DATABASE_URL: url.toString() }, encoding: "utf8", timeout: 60000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally {
    process.env.DATABASE_URL = oldUrl;
    await closeApp?.();
    await client?.end();
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
    await admin.end();
  }
});
