import "./fixtures/server-runtime";

import assert from "node:assert/strict";
import test from "node:test";

import { sameOrigin } from "../src/lib/collection-import/http-api";

test("collection import accepts an exact loopback origin only in development", (t) => {
  const originalEnvironment = process.env.NODE_ENV;
  const originalSiteUrl = process.env.SITE_URL;
  t.after(() => {
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
    if (originalSiteUrl === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = originalSiteUrl;
  });
  const request = (url: string, origin?: string) => new Request(url + "/api/collection-imports", {
    method: "POST", headers: origin ? { Origin: origin } : undefined,
  });

  process.env.SITE_URL = "https://gikoteka.test";
  process.env.NODE_ENV = "development";
  for (const local of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
    assert.equal(sameOrigin(request(local, local)), true);
    assert.equal(sameOrigin(request(local, "https://other.test")), false);
    assert.equal(sameOrigin(request(local)), false);
  }
  assert.equal(sameOrigin(request("http://localhost:3000", "http://localhost:3001")), false);
  assert.equal(sameOrigin(request("https://other.test", "https://other.test")), false);

  process.env.NODE_ENV = "production";
  assert.equal(sameOrigin(request("http://localhost:3000", "http://localhost:3000")), false);
  assert.equal(sameOrigin(request("https://gikoteka.test", "https://gikoteka.test")), true);
});
