import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createMediaItemDuplicateAcknowledgementToken,
  isExactMediaItemDuplicate,
  normalizeMediaItemDuplicateTitle,
  verifyMediaItemDuplicateAcknowledgementToken,
  type MediaItemDuplicateCheckInput,
  type MediaItemDuplicateMatch,
} from "@/lib/media/media-item-duplicates";
import { normalizeMediaItemTitleAliases } from "@/lib/media/title-aliases";
import { hasMediaItemDuplicateIdentityChanged } from "@/lib/media/media-item-duplicate-identity";

const form = {
  mediaType: "film",
  title: "The Matrix",
  originalTitle: "Матрица",
  releaseYear: 1999,
} satisfies MediaItemDuplicateCheckInput;

const match = {
  id: 7,
  code: "film-the-matrix",
  mediaType: "film",
  title: "Матрица",
  originalTitle: "The Matrix",
  releaseYear: 1999,
} satisfies MediaItemDuplicateMatch;

describe("media item duplicate checks", () => {
  it("skips duplicate search for unchanged edit identity and detects meaningful changes", () => {
    const previous = { ...form, aliases: ["Neo"] };
    assert.equal(hasMediaItemDuplicateIdentityChanged(previous, {
      ...previous,
      title: "  THE   MATRIX ",
      aliases: ["neo"],
    }), false);
    assert.equal(hasMediaItemDuplicateIdentityChanged(previous, { ...previous, title: "The Matrix Reloaded" }), true);
    assert.equal(hasMediaItemDuplicateIdentityChanged(previous, { ...previous, aliases: ["Neo", "Морфеус"] }), true);
    assert.equal(hasMediaItemDuplicateIdentityChanged(previous, { ...previous, releaseYear: 2003 }), true);
  });
  it("normalizes title whitespace and casing", () => {
    assert.equal(normalizeMediaItemDuplicateTitle("  The   Matrix  "), "the matrix");
    assert.equal(normalizeMediaItemDuplicateTitle("ЁЖИК"), "ежик");
  });

  it("detects exact duplicates by media type, comparable title and release year", () => {
    assert.equal(isExactMediaItemDuplicate(form, match), true);
    assert.equal(
      isExactMediaItemDuplicate(form, {
        ...match,
        releaseYear: 2003,
      }),
      false,
    );
    assert.equal(
      isExactMediaItemDuplicate(form, {
        ...match,
        mediaType: "book",
      }),
      false,
    );
    assert.equal(
      isExactMediaItemDuplicate(
        {
          ...form,
          releaseYear: null,
        },
        match,
      ),
      false,
    );
  });

  it("allows game platform differences only when both platform sets are known and disjoint", () => {
    const game = { ...form, mediaType: "game" as const, platformIds: [1] };
    const other = { ...match, mediaType: "game", platformIds: [2] };
    assert.equal(isExactMediaItemDuplicate(game, other), false);
    assert.equal(isExactMediaItemDuplicate(game, { ...other, platformIds: [2, 1] }), true);
    assert.equal(isExactMediaItemDuplicate(game, { ...other, platformIds: [] }), true);
    assert.equal(isExactMediaItemDuplicate({ ...game, platformIds: undefined }, other), true);
    assert.equal(isExactMediaItemDuplicate({ ...form, platformIds: [1] }, { ...match, platformIds: [2] }), true);
  });

  it("binds game acknowledgement to platforms", () => {
    process.env.MEDIA_ITEM_DUPLICATE_SECRET = "test-duplicate-secret";
    const game = { ...form, mediaType: "game" as const, platformIds: [1, 2] };
    const token = createMediaItemDuplicateAcknowledgementToken({ form: game, matches: [match] });
    assert.equal(verifyMediaItemDuplicateAcknowledgementToken(token, { form: { ...game, platformIds: [2, 1] }, matches: [match] }), true);
    assert.equal(verifyMediaItemDuplicateAcknowledgementToken(token, { form: { ...game, platformIds: [3] }, matches: [match] }), false);
  });

  it("signs duplicate acknowledgement for the current form and matches", () => {
    process.env.MEDIA_ITEM_DUPLICATE_SECRET = "test-duplicate-secret";

    const token = createMediaItemDuplicateAcknowledgementToken({
      form,
      matches: [match],
    });

    assert.equal(
      verifyMediaItemDuplicateAcknowledgementToken(token, {
        form,
        matches: [match],
      }),
      true,
    );
    assert.equal(
      verifyMediaItemDuplicateAcknowledgementToken(token, {
        form: { ...form, title: "The Matrix Reloaded" },
        matches: [match],
      }),
      false,
    );
    assert.equal(
      verifyMediaItemDuplicateAcknowledgementToken(token, {
        form,
        matches: [{ ...match, id: 8 }],
      }),
      false,
    );
    assert.equal(verifyMediaItemDuplicateAcknowledgementToken(`${token}x`, { form, matches: [match] }), false);
  });

  it("keeps acknowledgement stable after shared alias normalization", () => {
    process.env.MEDIA_ITEM_DUPLICATE_SECRET = "test-duplicate-secret";
    const aliases = normalizeMediaItemTitleAliases(
      ["", " the matrix ", "Neo", "neo", " Матрица "],
      { title: form.title, originalTitle: form.originalTitle },
    );
    const normalizedForm = { ...form, aliases };
    const token = createMediaItemDuplicateAcknowledgementToken({
      form: normalizedForm,
      matches: [match],
    });

    assert.deepEqual(aliases, ["Neo"]);
    assert.equal(
      verifyMediaItemDuplicateAcknowledgementToken(token, {
        form: normalizedForm,
        matches: [match],
      }),
      true,
    );
  });
});
