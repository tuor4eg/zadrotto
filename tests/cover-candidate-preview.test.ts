import assert from "node:assert/strict";
import test from "node:test";
import { getCoverCandidatePreviewUrl, createCoverCandidateToken, verifyCoverCandidateToken } from "../src/lib/covers/candidates";
import type { CoverCandidate } from "../src/lib/covers/types";

const logo: CoverCandidate = {
  sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Rammstein_logo_2.svg",
  id: "musicbrainz:logo", provider: "musicbrainz", title: "Rammstein", imageType: "logo",
  imageUrl: "https://upload.wikimedia.org/wikipedia/commons/6/66/Rammstein_logo_2.svg?utm_source=commons.wikimedia.org",
  thumbnailUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/66/Rammstein_logo_2.svg/500px-Rammstein_logo_2.svg.png",
};

test("SVG logos use the raster thumbnail without modifying the original candidate", () => {
  assert.equal(getCoverCandidatePreviewUrl(logo, true), logo.thumbnailUrl);
  assert.equal(getCoverCandidatePreviewUrl({ ...logo, imageUrl: logo.imageUrl.replace(".svg?", ".SVG?") }, true), logo.thumbnailUrl);
  const previous = process.env.COVER_CANDIDATE_SECRET;
  process.env.COVER_CANDIDATE_SECRET = "preview-regression-secret";
  try {
    const saved = verifyCoverCandidateToken(createCoverCandidateToken(logo));
    assert.equal(saved?.imageUrl, logo.imageUrl);
  } finally {
    if (previous === undefined) delete process.env.COVER_CANDIDATE_SECRET;
    else process.env.COVER_CANDIDATE_SECRET = previous;
  }
});

test("raster logos retain the original resolution; photos use thumbnails", () => {
  const raster = { ...logo, provider: "fanart-tv" as const, imageUrl: "https://assets.fanart.tv/fanart/logo.png" };
  assert.equal(getCoverCandidatePreviewUrl(raster, true), raster.imageUrl);
  assert.equal(getCoverCandidatePreviewUrl(logo, false), logo.thumbnailUrl);
  const withoutThumbnail = { ...raster, thumbnailUrl: undefined };
  assert.equal(getCoverCandidatePreviewUrl(withoutThumbnail, false), raster.imageUrl);
});
