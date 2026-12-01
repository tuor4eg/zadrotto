import assert from "node:assert/strict";
import { test } from "node:test";
import { createCoverCandidateToken, verifyCoverCandidateToken } from "@/lib/covers/candidates";

test("selected Commons candidate preserves original asset and attribution in signed token", () => {
  const previous = process.env.COVER_CANDIDATE_SECRET;
  process.env.COVER_CANDIDATE_SECRET = "isolated-cover-attribution-test-secret";
  try {
    const candidate = {
      id: "musicbrainz:artist:Q1:1:photo",
      provider: "musicbrainz" as const,
      title: "Artist",
      imageUrl: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Photo.jpg",
      thumbnailUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Photo.jpg/500px-Photo.jpg",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Photo.jpg",
      attribution: {
        author: "Photographer",
        licenseName: "CC BY-SA 4.0",
        licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
        sourceUrl: "https://commons.wikimedia.org/wiki/File:Photo.jpg",
        originalUrl: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Photo.jpg",
        changes: "",
      },
    };
    assert.deepEqual(verifyCoverCandidateToken(createCoverCandidateToken(candidate)), candidate);
  } finally {
    if (previous === undefined) delete process.env.COVER_CANDIDATE_SECRET;
    else process.env.COVER_CANDIDATE_SECRET = previous;
  }
});

test("selected Fanart candidate preserves rights and original source metadata in signed token", () => {
  const previous = process.env.COVER_CANDIDATE_SECRET;
  process.env.COVER_CANDIDATE_SECRET = "isolated-cover-attribution-test-secret";
  try {
    const candidate = {
      id: "fanart:artist:1",
      provider: "musicbrainz" as const,
      title: "Artist",
      imageUrl: "https://assets.fanart.tv/fanart/music/artist/artistthumb/photo.jpg",
      sourcePageUrl: "https://fanart.tv/artist/artist/",
      attribution: {
        author: "",
        licenseName: "",
        licenseUrl: "",
        sourceUrl: "https://fanart.tv/artist/artist/",
        originalUrl: "https://assets.fanart.tv/fanart/music/artist/artistthumb/photo.jpg",
        changes: "",
        copyright: "Unknown",
        sourceLink: "https://photographer.example/photo",
      },
    };
    assert.deepEqual(verifyCoverCandidateToken(createCoverCandidateToken(candidate)), candidate);
    for (const key of ["copyright", "sourceLink"] as const) {
      const invalid = { ...candidate, attribution: { ...candidate.attribution, [key]: 123 } };
      assert.equal(verifyCoverCandidateToken(createCoverCandidateToken(invalid as unknown as typeof candidate)), null);
    }
  } finally {
    if (previous === undefined) delete process.env.COVER_CANDIDATE_SECRET;
    else process.env.COVER_CANDIDATE_SECRET = previous;
  }
});

test("cover tokens preserve logo and photo types and reject unknown types", () => {
  const previous = process.env.COVER_CANDIDATE_SECRET;
  process.env.COVER_CANDIDATE_SECRET = "isolated-image-type-test-secret";
  try {
    const base = {
      id: "music:artist:hdmusiclogo:1", provider: "fanart-tv" as const, title: "Artist",
      imageUrl: "https://assets.fanart.tv/fanart/music/logo.png",
      sourcePageUrl: "https://fanart.tv/",
    };
    for (const imageType of ["cover", "logo", "photo"] as const) {
      assert.equal(verifyCoverCandidateToken(createCoverCandidateToken({ ...base, imageType }))?.imageType, imageType);
    }
    assert.equal(verifyCoverCandidateToken(createCoverCandidateToken({
      ...base, imageType: "unexpected" as "logo",
    })), null);
    assert.equal(verifyCoverCandidateToken(createCoverCandidateToken(base))?.imageType, undefined);
  } finally {
    if (previous === undefined) delete process.env.COVER_CANDIDATE_SECRET;
    else process.env.COVER_CANDIDATE_SECRET = previous;
  }
});
