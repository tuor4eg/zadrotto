import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  buildFirstExperiencedYearOptions,
  formatFirstExperiencedDate,
  formatFirstExperiencedInputValue,
  getInitialFirstExperiencedInputValue,
  isFirstExperienceBeforeRelease,
  parseFirstExperiencedInput,
} from "../src/lib/authors/experience-date";

describe("formatFirstExperiencedDate", () => {
  it("adapts date selector columns to the selected precision", () => {
    const fields = readFileSync("src/components/ui/rating-experience-fields.tsx", "utf8");

    assert.match(fields, /selectedExperiencePrecision === "year"[\s\S]*"grid-cols-1"[\s\S]*selectedExperiencePrecision === "month"[\s\S]*"sm:grid-cols-2"[\s\S]*"sm:grid-cols-3"/);
    assert.match(fields, /selectedExperiencePrecision !== "year" \? \(\s*<ArchiveSelect\s+ariaLabel="Месяц знакомства"/);
    assert.match(fields, /selectedExperiencePrecision === "day" \? \(\s*<ArchiveSelect\s+ariaLabel="День знакомства"/);
    for (const label of ["Год знакомства", "Месяц знакомства", "День знакомства"]) {
      assert.ok(fields.includes(`ariaLabel="${label}"`));
    }
  });

  it("formats first experience dates by stored precision", () => {
    assert.equal(formatFirstExperiencedDate("1991-01-01", "year"), "1991");
    assert.equal(formatFirstExperiencedDate("1991-03-01", "month"), "март 1991");
    assert.equal(formatFirstExperiencedDate("1991-03-05", "day"), "5 марта 1991");
  });

  it("keeps empty or invalid dates explicit", () => {
    assert.equal(formatFirstExperiencedDate(null, "year"), null);
    assert.equal(formatFirstExperiencedDate("1991-01-01", null), null);
    assert.equal(formatFirstExperiencedDate("not-a-date", "day"), null);
  });

  it("formats date values for precision-specific form inputs", () => {
    assert.equal(formatFirstExperiencedInputValue("1991-03-05", "year"), "1991");
    assert.equal(formatFirstExperiencedInputValue("1991-03-05", "month"), "1991-03");
    assert.equal(formatFirstExperiencedInputValue("1991-03-05", "day"), "1991-03-05");
  });

  it("defaults acquaintance year only for records released this year", () => {
    assert.equal(getInitialFirstExperiencedInputValue({
      currentFirstExperiencedAt: null,
      currentFirstExperiencedPrecision: "year",
      currentYear: 2026,
      releaseYear: 2026,
    }), "2026");
    assert.equal(getInitialFirstExperiencedInputValue({
      currentFirstExperiencedAt: null,
      currentFirstExperiencedPrecision: "year",
      currentYear: 2026,
      releaseYear: 2020,
    }), "");
    assert.equal(getInitialFirstExperiencedInputValue({
      currentFirstExperiencedAt: "2021-01-01",
      currentFirstExperiencedPrecision: "year",
      currentYear: 2026,
      releaseYear: 2026,
    }), "2021");
  });

  it("offers an explicit unspecified acquaintance year", () => {
    const fields = readFileSync("src/components/ui/rating-experience-fields.tsx", "utf8");

    assert.match(fields, /\{ label: "Не указан", value: "" \}/);
    assert.match(fields, /const submittedExperienceValue = selectedExperienceValue/);
  });

  it("parses precision-specific form inputs to stored dates", () => {
    assert.deepEqual(parseFirstExperiencedInput("1991", "year"), {
      firstExperiencedAt: "1991-01-01",
      firstExperiencedPrecision: "year",
    });
    assert.deepEqual(parseFirstExperiencedInput("1991-03", "month"), {
      firstExperiencedAt: "1991-03-01",
      firstExperiencedPrecision: "month",
    });
    assert.deepEqual(parseFirstExperiencedInput("1991-03-05", "day"), {
      firstExperiencedAt: "1991-03-05",
      firstExperiencedPrecision: "day",
    });
  });

  it("rejects mismatched experience date precision", () => {
    assert.equal(parseFirstExperiencedInput("1991-03", "year"), null);
    assert.equal(parseFirstExperiencedInput("1991", "month"), null);
    assert.equal(parseFirstExperiencedInput("1991-03-05", "unknown"), null);
  });

  it("limits first experience year options to release year when known", () => {
    assert.deepEqual(buildFirstExperiencedYearOptions({
      currentYear: 2026,
      minYear: 1950,
      releaseYear: 2020,
    }), ["2026", "2025", "2024", "2023", "2022", "2021", "2020"]);
  });

  it("keeps existing out-of-range first experience year visible", () => {
    assert.deepEqual(buildFirstExperiencedYearOptions({
      currentYear: 2026,
      minYear: 1950,
      releaseYear: 2020,
      selectedYear: "2018",
    }), ["2018", "2026", "2025", "2024", "2023", "2022", "2021", "2020"]);
  });

  it("detects first experience dates before release year", () => {
    assert.equal(isFirstExperienceBeforeRelease({
      firstExperiencedAt: "2018-01-01",
      releaseYear: 2020,
    }), true);
    assert.equal(isFirstExperienceBeforeRelease({
      firstExperiencedAt: "2020-01-01",
      releaseYear: 2020,
    }), false);
    assert.equal(isFirstExperienceBeforeRelease({
      firstExperiencedAt: "2018-01-01",
      releaseYear: null,
    }), false);
  });
});
