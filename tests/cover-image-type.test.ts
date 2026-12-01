import assert from "node:assert/strict";
import test from "node:test";
import { persistedCoverImageType } from "../src/lib/covers/image-type";
import type { CoverSourceInput } from "../src/lib/covers/types";

const source: CoverSourceInput = { provider: "musicbrainz", externalId: "artist", pageUrl: null, imageType: "logo" };

test("only music images from MusicBrainz or Fanart preserve logo type", () => {
  assert.equal(persistedCoverImageType("music", source), "logo");
  assert.equal(persistedCoverImageType("music", { ...source, provider: "fanart-tv" }), "logo");
  for (const mediaType of ["film", "game", "series", "book"]) {
    assert.equal(persistedCoverImageType(mediaType, source), "cover");
  }
  assert.equal(persistedCoverImageType("music", { ...source, provider: "tmdb" }), "cover");
});

test("legacy sources, manual uploads and removed covers use cover", () => {
  assert.equal(persistedCoverImageType("music", { ...source, imageType: "photo" }), "photo");
  assert.equal(persistedCoverImageType("music", { ...source, imageType: undefined }), "cover");
  assert.equal(persistedCoverImageType("music", { ...source, provider: null }), "cover");
  assert.equal(persistedCoverImageType("music", { provider: null, externalId: null, pageUrl: null }), "cover");
});
