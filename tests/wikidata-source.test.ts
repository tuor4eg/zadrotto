import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { downloadWikidataCsv } from "../src/lib/wikidata/source";

const csv = "item,kp,tmdbMovie,tmdbTv,imdb\r\nhttp://www.wikidata.org/entity/Q1,001,22,,tt0000001\r\n";

test("Wikidata streams CSV to disk and requests the four identifier properties", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "wikidata-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, "https://query.wikidata.org/sparql");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("accept"), "text/csv");
    assert.match(new Headers(init.headers).get("user-agent") ?? "", /Geekoteka/);
    for (const property of ["P2603", "P4947", "P4983", "P345"]) {
      assert.match(url.searchParams.get("query") ?? "", new RegExp(`wdt:${property}\\b`));
    }
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8" } });
  });

  const path = join(directory, "dump.csv");
  assert.equal(await downloadWikidataCsv(path, new AbortController().signal), Buffer.byteLength(csv));
  assert.equal(await readFile(path, "utf8"), csv);
});

test("Wikidata rejects a truncated CSV, HTML and upstream HTTP errors", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "wikidata-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const cases = [
    { body: csv.slice(0, -4), status: 200, contentType: "text/csv", code: "wikidata-incomplete-csv" },
    { body: "<html>", status: 200, contentType: "text/html", code: "wikidata-response" },
    { body: "unavailable", status: 503, contentType: "text/csv", code: "wikidata-response" },
  ];
  for (const [index, { body, status, contentType, code }] of cases.entries()) {
    const mock = t.mock.method(globalThis, "fetch", async () =>
      new Response(body, { status, headers: { "content-type": contentType } }));
    try {
      await assert.rejects(downloadWikidataCsv(join(directory, `${index}.csv`), new AbortController().signal), { code });
    } finally {
      mock.mock.restore();
    }
  }
});
