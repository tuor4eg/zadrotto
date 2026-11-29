import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync("src/app/catalog-header-controls.tsx", "utf8");
const globalsSource = readFileSync("src/app/globals.css", "utf8");
const selectSource = readFileSync("src/components/ui/archive-select.tsx", "utf8");

describe("catalog header controls", () => {
  it("shows date added as the first sorting option", () => {
    assert.match(
      source,
      /const CATALOG_SORT_LABELS[\s\S]*created_at: "Дата добавления",[\s\S]*title: "Название",/,
    );
  });

  it("keeps filter and sort popovers visible in the shared header row", () => {
    assert.match(source, /overflow-visible lg:flex lg:flex-nowrap/);
    assert.doesNotMatch(source, /lg:overflow-hidden/);
    assert.doesNotMatch(source, /isCompact|setIsCompact|compact:/);
  });

  it("renders all icon actions in the header as round buttons", () => {
    assert.doesNotMatch(source, /ArchiveExplorationLauncher/);
    assert.match(source, /grid-cols-\[minmax\(0,1fr\)_2\.25rem_2\.25rem\]/);
    assert.match(source, /aria-controls=\{filtersMenuId\}[\s\S]*?className=\{`[^`]*rounded-full/);
    assert.match(source, /compact\s+menuClassName="archive-catalog-sort-menu/);
  });

  it("uses the admin notification badge appearance for active filters without a count", () => {
    assert.match(
      source,
      /hasActiveFilters[\s\S]*aria-hidden="true"[\s\S]*className="absolute right-0 top-0 size-2\.5 rounded-full bg-red-700 shadow-sm"/,
    );
  });

  it("keeps the year select usable inside the filter menu", () => {
    assert.match(selectSource, /createPortal\(/);
    assert.match(selectSource, /data-archive-select-menu=""/);
    assert.match(
      source,
      /closest\("\[data-archive-select-menu\]"\)/,
    );
  });

  it("keeps the filter menu viewport-fixed below the mobile toolbar", () => {
    assert.match(source, /archive-catalog-filter-menu/);
    assert.match(source, /getBoundingClientRect\(\)[\s\S]*triggerRect\.bottom \+ 8/);
    assert.match(source, /--archive-catalog-filter-menu-top/);
    assert.match(globalsSource, /\.archive-catalog-filter-menu\s*\{[\s\S]*position: fixed/);
    assert.match(globalsSource, /safe-area-inset-(?:top|right|left)/);
    assert.match(
      globalsSource,
      /@media \(min-width: 1024px\)[\s\S]*\.archive-catalog-filter-menu\s*\{[\s\S]*position: absolute/,
    );
  });
});
