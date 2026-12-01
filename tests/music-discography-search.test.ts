import assert from "node:assert/strict";
import test from "node:test";
import { filterMusicDiscography } from "../src/lib/media/music-discography-search";

const parts = [
  { id: 1, name: "Камнем по голове", facts: { tracklist: [{ title: "Лесник" },{ title: "Дурак и молния" }] } },
  { id: 2, name: "Акустический альбом", facts: { tracklist: [{ title: "Прыгну со скалы" }] } },
  { id: 3, name: "Ещё один альбом", facts: {} },
];
const ids = (query: string) => filterMusicDiscography(parts,query).map(part => part.id);

test("search matches release and song names with shared Russian normalization", () => {
  assert.deepEqual(ids("КАМНЕМ"),[1]);
  assert.deepEqual(ids("  прыгну СО  скалы "),[2]);
  assert.deepEqual(ids("еще"),[3]);
  assert.deepEqual(ids("альбом"),[2,3]);
});
test("reset restores the full list and missing song titles do not crash search", () => {
  assert.deepEqual(ids("  "),[1,2,3]);
  assert.deepEqual(ids("не существует"),[]);
  assert.deepEqual(filterMusicDiscography([{ name:null, facts:{ tracklist:[null,[],{}, { title:42 }] } }],"song"),[]);
  assert.deepEqual(parts.map(part => part.id),[1,2,3]);
});
