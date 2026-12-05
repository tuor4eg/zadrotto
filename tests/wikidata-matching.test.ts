import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

import { getDb } from "../src/db";
import { buildExternalIdMatchQuery, matchExternalId, matchExternalIds } from "../src/lib/wikidata/matching";

const source = { namespace: "kinopoisk", externalId: "001" };
const missing = { namespace: "imdb", externalId: "tt0000999" };
const targets = ["tmdb:movie", "imdb"];

function row(wikidataId: string, namespace: string | null, id: string | null) {
  return {
    source_namespace: source.namespace, source_id: source.externalId,
    wikidata_id: wikidataId, target_namespace: namespace, target_id: id,
  };
}

function mockQuery(t: TestContext, rows: ReturnType<typeof row>[]) {
  process.env.DATABASE_URL ??= "postgres://test:test@localhost/test";
  const mock = t.mock.method(getDb(), "execute", async (query: SQL) => {
    assert.ok(query instanceof SQL);
    return rows;
  });
  t.after(() => mock.mock.restore());
  return mock;
}

test("batch preserves source order, deduplicates query keys and reports absent IDs", async (t) => {
  const mock = mockQuery(t, [row("Q1", "imdb", "tt0000001"), row("Q1", "tmdb:movie", "22")]);
  assert.deepEqual(await matchExternalIds([], targets), []);
  const results = await matchExternalIds([missing, source, source], targets);
  assert.equal(mock.mock.callCount(), 1);
  const query = new PgDialect().sqlToQuery(mock.mock.calls[0].arguments[0]);
  assert.deepEqual(JSON.parse(String(query.params[0])), [
    { namespace: "imdb", external_id: "tt0000999" }, { namespace: "kinopoisk", external_id: "001" },
  ]);
  assert.deepEqual(JSON.parse(String(query.params[1])), targets);
  assert.deepEqual(results.map(({ source, status }) => [source, status]), [
    [missing, "missing"], [source, "unique"], [source, "unique"],
  ]);
  assert.deepEqual(results[1].candidates, [{
    wikidataId: "Q1", identifiers: [{ namespace: "imdb", externalId: "tt0000001" }, { namespace: "tmdb:movie", externalId: "22" }],
  }]);
});

test("multiple QIDs remain ambiguous even when only one has requested IDs", async (t) => {
  mockQuery(t, [row("Q1", "imdb", "tt0000001"), row("Q2", null, null)]);
  const result = await matchExternalId(source, ["imdb"]);
  assert.equal(result.status, "ambiguous");
  assert.deepEqual(result.candidates, [
    { wikidataId: "Q1", identifiers: [{ namespace: "imdb", externalId: "tt0000001" }] },
    { wikidataId: "Q2", identifiers: [] },
  ]);
});

test("multiple identifiers in one target namespace are ambiguous even with a single QID", async (t) => {
  mockQuery(t, [row("Q1", "imdb", "tt0000001"), row("Q1", "imdb", "tt0000002")]);
  const result = await matchExternalId(source);
  assert.equal(result.status, "ambiguous");
  assert.equal(result.candidates[0].identifiers.length, 2);
});

test("a known QID without requested target IDs is visible with missing status", async (t) => {
  mockQuery(t, [row("Q1", null, null)]);
  const result = await matchExternalId(source, []);
  assert.equal(result.status, "missing");
  assert.deepEqual(result.candidates, [{ wikidataId: "Q1", identifiers: [] }]);
});

test("default targets exclude source namespace and explicit targets are bound as values", () => {
  const dialect = new PgDialect();
  assert.match(dialect.sqlToQuery(buildExternalIdMatchQuery([source])).sql, /target\.namespace <> source\.namespace/);
  const namespace = "other'); select 1; --";
  const explicit = dialect.sqlToQuery(buildExternalIdMatchQuery([source], [namespace]));
  assert.ok(!explicit.sql.includes(namespace));
  assert.equal(explicit.params[1], JSON.stringify([namespace]));
});
