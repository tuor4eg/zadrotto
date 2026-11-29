import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { mapFranchiseSuggestionOptions } from "../src/lib/media/franchise-suggestion-options";

describe("media item franchise moderation migration", () => {
  it("adds independent relation status, author attribution, and a queue index", () => {
    const migration = readFileSync("drizzle-archive/pre-baseline/0030_media_item_franchise_moderation.sql", "utf8");

    assert.match(migration, /ADD COLUMN "created_by_author_id" integer/);
    assert.match(migration, /ADD COLUMN "publication_status" "publication_status" DEFAULT 'published' NOT NULL/);
    assert.match(migration, /media_item_franchises_publication_status_idx/);
  });
});

describe("public franchise links", () => {
  it("requires the link itself to be published", () => {
    const mediaQueries = readFileSync("src/db/queries/media-items.ts", "utf8");
    const franchiseQueries = readFileSync("src/db/queries/franchises.ts", "utf8");

    assert.match(
      mediaQueries,
      /'publicationStatus', "media_item_franchises"\."publication_status"/,
    );
    assert.match(
      mediaQueries,
      /"media_item_franchises"\."publication_status" = \$\{PUBLISHED_PUBLICATION_STATUS\}/,
    );
    assert.match(franchiseQueries, /eq\(mediaItemFranchises\.publicationStatus, PUBLISHED_PUBLICATION_STATUS\)/);
  });

  it("passes every existing relation status to the author suggestion dialog", () => {
    const mediaQueries = readFileSync("src/db/queries/media-items.ts", "utf8");
    const mediaPage = readFileSync("src/app/media/[code]/page.tsx", "utf8");

    assert.match(mediaQueries, /franchiseLinkStatuses: franchiseLinkStatusesSql\(\)/);
    assert.match(mediaPage, /mapFranchiseSuggestionOptions\([\s\S]*item\.franchiseLinkStatuses/);
  });

  it("shows already assigned series as path tags in the public suggestion dialog", () => {
    const mediaPage = readFileSync("src/app/media/[code]/page.tsx", "utf8");
    const dialog = readFileSync("src/app/media-item-franchise-suggestion-dialog.tsx", "utf8");

    assert.match(mediaPage, /<MediaItemFranchiseSuggestionDialog[\s\S]*assignedFranchises=\{item\.franchises\}/);
    assert.match(dialog, /assignedFranchises: Array<\{/);
    assert.match(dialog, /Уже назначены/);
    assert.match(dialog, /franchise\.path\?\.map\(\(part\) => part\.title\)\.join\(" \/ "\)/);
  });

  it("disables linked series with a status label and leaves an unlinked series enabled", () => {
    const franchises = [
      { id: 1, title: "Published" },
      { id: 2, title: "Submitted" },
      { id: 3, title: "Rejected" },
      { id: 4, title: "Private" },
      { id: 5, title: "Unlinked" },
    ];
    const options = mapFranchiseSuggestionOptions(franchises, [
      { id: 1, publicationStatus: "published" },
      { id: 2, publicationStatus: "submitted" },
      { id: 3, publicationStatus: "rejected" },
      { id: 4, publicationStatus: "private" },
    ]);

    assert.deepEqual(
      options.map(({ disabled, disabledLabel, id }) => ({ disabled, disabledLabel, id })),
      [
        { id: 1, disabled: true, disabledLabel: "Уже привязана к записи" },
        { id: 2, disabled: true, disabledLabel: "Уже предложена и ожидает проверки" },
        { id: 3, disabled: true, disabledLabel: "Привязка отклонена" },
        { id: 4, disabled: true, disabledLabel: "Связь ещё не отправлена" },
        { id: 5, disabled: false, disabledLabel: undefined },
      ],
    );
  });

  it("hides an empty series block unless the viewer can edit series", () => {
    const preview = readFileSync("src/app/media-catalog-preview.tsx", "utf8");
    const details = readFileSync("src/app/media-item-details.tsx", "utf8");
    const identity = readFileSync("src/components/archive/archive-media-item-identity.tsx", "utf8");
    const franchiseLinks = readFileSync(
      "src/components/archive/media-item-franchise-links.tsx",
      "utf8",
    );

    assert.match(preview, /const showSeriesSection = item\.franchises\.length > 0 \|\| Boolean\(franchiseAction\)/);
    assert.match(preview, /\{showSeriesSection \? \(/);
    assert.doesNotMatch(preview, /Не указаны/);
    assert.equal(details.match(/item\.franchises\.length > 0 \|\| \(showFranchiseSection && franchiseActions\)/g)?.length, 2);
    assert.match(identity, /item\.franchises\.length > 0 \|\| \(showFranchiseSection && franchiseActions\)/);
    assert.match(preview, /<MediaItemFranchiseLinks[\s\S]*franchises=\{item\.franchises\}/);
    assert.match(franchiseLinks, /franchise\.path\?\.length \? franchise\.path : \[franchise\]/);
    assert.match(
      preview,
      /currentAuthor && canManageFranchises \? \([\s\S]*<MediaItemFranchiseSuggestionDialog[\s\S]*mapFranchiseSuggestionOptions\([\s\S]*item\.franchiseLinkStatuses/,
    );
  });

  it("hides relation statuses from guests and selects them for an author", () => {
    const mediaQueries = readFileSync("src/db/queries/media-items.ts", "utf8");

    assert.match(
      mediaQueries,
      /franchiseLinkStatuses: input\.currentAuthorId\s*\?\s*franchiseLinkStatusesSql\(\)\s*:\s*sql<MediaItemFranchiseLinkStatus\[]>\s*`'\[]'::jsonb`/,
    );
  });
});

describe("author franchise submission history", () => {
  it("reads only the author's franchises and links without duplicating an automatically linked new series", () => {
    const franchiseQueries = readFileSync("src/db/queries/franchises.ts", "utf8");

    assert.match(franchiseQueries, /export async function getAuthorFranchiseSubmissions\(authorId: number\)/);
    assert.match(franchiseQueries, /eq\(franchises\.createdByAuthorId, authorId\)/);
    assert.match(franchiseQueries, /eq\(mediaItemFranchises\.createdByAuthorId, authorId\)/);
    assert.match(franchiseQueries, /AUTHOR_FRANCHISE_SUBMISSION_STATUSES/);
    assert.match(franchiseQueries, /inArray\(franchises\.publicationStatus/);
    assert.match(franchiseQueries, /inArray\(\s*mediaItemFranchises\.publicationStatus/);
    assert.match(franchiseQueries, /notExists\(/);
  });
});

describe("franchise review is retired", () => {
  it("keeps series out of admin and author proposal navigation", () => {
    assert.doesNotMatch(readFileSync("src/app/admin/(protected)/admin-nav-menu.tsx", "utf8"), /franchise-review|submittedFranchisesCount/);
    assert.doesNotMatch(readFileSync("src/app/author/(protected)/author-proposals-menu.tsx", "utf8"), /href="\/author\/series"/);
  });
});
