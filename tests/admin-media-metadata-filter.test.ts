import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const query = readFileSync("src/db/queries/media-items.ts", "utf8");
const page = readFileSync("src/app/admin/(protected)/media/page.tsx", "utf8");
const filters = readFileSync("src/app/admin/(protected)/media/media-filters-form.tsx", "utf8");
const migration = readFileSync("drizzle-archive/pre-baseline/0087_media_metadata_issue.sql", "utf8");
const metadataQuery = readFileSync("src/db/queries/media-item-metadata.ts", "utf8");

test("metadata filters share the same missing-facts condition, with an attempt required only for not found", () => {
  assert.match(query, /if \(input\.metadataFilter\) \{\s*if \(input\.metadataFilter === "missing"\) \{\s*conditions\.push\(isNotNull\(mediaItems\.metadataAttemptedAt\)\)/);
  assert.match(query, /not exists \([\s\S]*mediaMetadataFactsSql\(\)\} <> '\{\}'::jsonb/);
  assert.match(query, /const filterCondition = adminMediaFilterConditions\(input\);[\s\S]*count\(\*\)::int[\s\S]*\.where\(filterCondition\);[\s\S]*\.where\(filterCondition\)/);
});

test("catalog preserves the metadata filter through other filters, pagination, and reset", () => {
  assert.match(filters, /updateFilterParam\(nextSearchParams, "metadata"/);
  assert.match(filters, /<option value="absent">Метаданные отсутствуют<\/option>/);
  assert.match(filters, /<option value="missing">Метаданные не найдены<\/option>/);
  assert.match(filters, /router\.replace\(pathname, \{ scroll: false \}\)/);
  assert.match(page, /metadata: metadataFilter \?\? undefined/);
  assert.match(page, /metadataFilter=\{metadataFilter\}/);
  assert.match(page, /<AdminMetadataIssue item=\{item\} \/>/g);
  assert.match(page, /Метаданные отсутствуют" : "Метаданные не найдены"\}: \{mediaResult\.totalCount\}/);
  assert.match(migration, /metadata_issue_code/);
  assert.match(metadataQuery, /Object\.keys\(input\.facts\)\.length > 0[\s\S]*metadataIssueCode: null/);
});

test("publication status filters the admin list, counts, pagination and export", () => {
  assert.match(filters, /updateFilterParam\(nextSearchParams, "status", nextFilters.status, "all"\)/);
  for (const status of ["published", "private"]) {
    assert.ok(filters.includes(`<option value="${status}">{PUBLICATION_STATUS_LABELS.${status}}</option>`));
  }
  assert.match(page, /getAdminMediaItems\(\{\s*status,/);
  assert.match(page, /getAdminMediaTypeCounts\(\{ status,/);
  assert.match(page, /const paginationSearchParams = \{\s*status,/);
  assert.match(query, /if \(input.status\) conditions.push\(eq\(mediaItems.publicationStatus, input.status\)\)/);
  assert.match(page, /status \? \{ status \} : \{\}/);
  assert.match(readFileSync("src/lib/admin-exports/create.ts", "utf8"), /status: value.status/);
  assert.match(readFileSync("src/lib/admin-exports/generate.ts", "utf8"), /eq\(mediaItems.publicationStatus, filters.status\)/);
});
