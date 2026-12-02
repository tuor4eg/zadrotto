import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeMusicBrainzWorkTitle } from "../src/lib/providers/musicbrainz-work-title";

test("release group titles in the MusicBrainz catalog identify the same work across parts and editions", () => {
  const works = [
    ["Последнее испытание Часть 1", "Последнее испытание Часть 2", "последнее испытание"],
    ["TODD. Акт 1. Праздник крови", "TODD. Акт 2. На краю", "todd"],
    ["Фауст-2. Первый акт", "Фауст-2. Второй акт", "фауст 2"],
    ["Юнона и Авось", "«Юнона и Авось»", "юнона и авось"],
  ];
  for (const [first, second, expected] of works) {
    assert.equal(normalizeMusicBrainzWorkTitle(first), expected);
    assert.equal(normalizeMusicBrainzWorkTitle(second), expected);
  }
});

test("recognized part and act suffixes allow Arabic, Roman and written numerals", () => {
  const titles = [
    "Work (Part 2)",
    "Work: Act II",
    "Work – Part Two",
    "Work, Second Act",
    "Work [Часть вторая]",
    "Work. Второе действие",
    "Work: Акт 2-й",
  ];
  for (const title of titles) {
    assert.equal(normalizeMusicBrainzWorkTitle(title), "work", title);
  }
});

test("numbered names and unmarked subtitles retain their distinguishing words", () => {
  assert.notEqual(normalizeMusicBrainzWorkTitle("Фауст-2"), normalizeMusicBrainzWorkTitle("Фауст"));
  assert.notEqual(normalizeMusicBrainzWorkTitle("TODD: Праздник крови"), normalizeMusicBrainzWorkTitle("TODD"));
  assert.notEqual(normalizeMusicBrainzWorkTitle("Work: Particle 2"), normalizeMusicBrainzWorkTitle("Work"));
});
