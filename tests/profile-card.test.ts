import assert from "node:assert/strict";
import test from "node:test";
import { mostStudiedDecade, topRatedTypes } from "../src/components/profile-card/data";

const types = ["game", "film", "book", "other", "anime"].map(code => ({ code, name: code, description: null }));

test("card ranks only enabled types by rated records with a deterministic tie break", () => {
  const distribution = [
    { mediaType: "hidden", ratingsCount: 200 },
    { mediaType: "other", ratingsCount: 120 },
    { mediaType: "game", ratingsCount: 8 },
    { mediaType: "film", ratingsCount: 8 },
    { mediaType: "book", ratingsCount: 10 },
  ];
  assert.deepEqual(topRatedTypes(types, distribution).map(item => item.code), ["other", "book", "film"]);
});

test("card leaves out empty media slots", () => {
  assert.deepEqual(topRatedTypes(types, []), []);
  assert.deepEqual(topRatedTypes(types, [
    { mediaType: "film", ratingsCount: 0 },
    { mediaType: "book", ratingsCount: 1 },
  ]), [{ code: "book", name: "book", count: 1 }]);
});

test("card groups release years by decade and prefers the newer decade on ties", () => {
  const years = [{ year: 1999, count: 4 }, { year: 2000, count: 3 }, { year: 2009, count: 2 }];
  assert.equal(mostStudiedDecade(years), 2000);
  assert.equal(mostStudiedDecade([{ year: 2010, count: 5 }, ...years]), 2010);
  assert.equal(mostStudiedDecade([]), null);
});
