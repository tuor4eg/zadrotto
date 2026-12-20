import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

import type { DbTransaction } from "../src/db/transaction";

import {
  achievementMechanicRegistry,
  getAchievementMechanic,
} from "../src/lib/achievements/catalog";

const schemaSource = readFileSync("src/db/schema.ts", "utf8");
const migrationSource = readFileSync("drizzle-archive/pre-baseline/0060_domain_events_achievements.sql", "utf8");
const mechanicsMigrationSource = readFileSync("drizzle-archive/pre-baseline/0065_achievement_mechanics_levels.sql", "utf8");
const transactionSource = readFileSync("src/db/transaction.ts", "utf8");
const dispatcherSource = readFileSync("src/lib/domain-events/dispatcher.ts", "utf8");
const ratingSource = readFileSync("src/db/queries/ratings.ts", "utf8");
const reviewSource = readFileSync("src/db/queries/contribution-reviews.ts", "utf8");
const friendsSource = readFileSync("src/db/queries/friends.ts", "utf8");
const mediaSource = readFileSync("src/db/queries/media-items.ts", "utf8");
const franchiseSource = readFileSync("src/db/queries/franchises.ts", "utf8");
const achievementConsumerSource = readFileSync("src/lib/achievements/consumer.ts", "utf8");
const achievementServiceSource = readFileSync("src/lib/achievements/service.ts", "utf8");
const backfillSource = readFileSync("src/lib/achievements/backfill.ts", "utf8");
const achievementQuerySource = readFileSync("src/db/queries/achievements.ts", "utf8");
const achievementImageSource = readFileSync("src/lib/achievements/images.ts", "utf8");
const achievementAdminActionSource = readFileSync(
  "src/app/admin/(protected)/achievements/actions.ts",
  "utf8",
);
const achievementNewPageSource = readFileSync(
  "src/app/admin/(protected)/achievements/new/page.tsx",
  "utf8",
);
const achievementConfigurationSource = readFileSync(
  "src/app/admin/(protected)/achievements/achievement-configuration-fields.tsx",
  "utf8",
);
const achievementImageRouteSource = readFileSync(
  "src/app/achievement-images/[...objectKey]/route.ts",
  "utf8",
);
const achievementImagePickerSource = readFileSync(
  "src/components/achievements/achievement-image-picker.tsx",
  "utf8",
);
const toastHostSource = readFileSync(
  "src/components/achievements/achievement-toast-host.tsx",
  "utf8",
);
const archiveToastsSource = readFileSync("src/components/ui/archive-toasts.tsx", "utf8");

describe("domain event foundation", () => {
  it("stores immutable facts, a transactional outbox, and idempotent consumptions", () => {
    assert.match(schemaSource, /export const domainEvents = pgTable/);
    assert.match(schemaSource, /export const domainEventOutbox = pgTable/);
    assert.match(schemaSource, /export const domainEventConsumptions = pgTable/);
    assert.match(migrationSource, /domain_event_outbox_pending_idx[\s\S]*dispatched_at" is null/);
    assert.match(
      migrationSource,
      /PRIMARY KEY\("event_id","consumer_key"\)/,
    );
    assert.match(dispatcherSource, /onConflictDoNothing\(\)[\s\S]*consumer\.handle\(tx, typedEvent\)/);
    assert.match(dispatcherSource, /from\(domainEventOutbox\)[\s\S]*\.for\("update", \{ skipLocked: true \}\)/);
    assert.match(dispatcherSource, /if \(!outbox \|\| outbox\.dispatchedAt\) return \{ dispatched: false/);
  });

  it("commits event and outbox before best-effort immediate delivery", () => {
    assert.match(
      transactionSource,
      /const result = await db\.transaction[\s\S]*await Promise\.all\(eventIds\.map\(id => enqueueDomainEventDispatch\(id\)\)\)/,
    );
    assert.match(migrationSource, /'domain-events-recovery'[\s\S]*'\* \* \* \* \*'/);
  });

  it("emits events from the same database transaction as each business transition", () => {
    assert.match(ratingSource, /runInDomainEventTransaction[\s\S]*type: "rating\.created"/);
    assert.match(reviewSource, /runInDomainEventTransaction[\s\S]*type: "review\.published"/);
    assert.match(friendsSource, /runInDomainEventTransaction[\s\S]*type: "friend\.accepted"/);
    assert.match(mediaSource, /runInDomainEventTransaction[\s\S]*type: "media\.published"/);
    assert.match(franchiseSource, /runInDomainEventTransaction[\s\S]*type: "media-franchise\.published"/);
    assert.match(franchiseSource, /type: "franchise\.parent\.changed"/);
    assert.match(ratingSource, /if \(!existingRating\)/);
  });
});

describe("achievement consumer", () => {
  it("registers reusable mechanics with independently declared parameters", () => {
    assert.equal(achievementMechanicRegistry.length, 6);
    const rating = getAchievementMechanic("rating.authored.count");
    const review = getAchievementMechanic("review.authored.count");
    const media = getAchievementMechanic("media.authored.count");
    const quizCorrect = getAchievementMechanic("quiz.correct.count");
    const quizWin = getAchievementMechanic("quiz.win.count");
    const confirmedBugReports = getAchievementMechanic("bug-report.confirmed.count");
    assert.deepEqual(rating?.params.map(({ code }) => code), ["mediaType", "seriesId", "creatorId", "tagId"]);
    assert.deepEqual(review?.params.map(({ code }) => code), ["mediaType", "seriesId", "creatorId", "tagId"]);
    assert.deepEqual(media?.params.map(({ code }) => code), ["mediaType", "seriesId", "creatorId", "tagId"]);
    assert.deepEqual(quizCorrect?.params.map(({ code }) => code), ["mediaType"]);
    assert.deepEqual(quizWin?.params, []);
    assert.deepEqual(confirmedBugReports?.params, []);
    assert.notEqual(rating?.params, review?.params);
    assert.notEqual(review?.params, media?.params);
    assert.deepEqual(review?.eventTypes, [
      "review.published", "media.published", "media-franchise.published", "franchise.parent.changed", "media-tag.changed",
    ]);
    assert.deepEqual(media?.eventTypes, [
      "media.published", "media-franchise.published", "franchise.parent.changed", "media-tag.changed",
    ]);
    assert.deepEqual(rating?.parseParams({ mediaType: "film", seriesId: 42 }), {
      mediaType: "film",
      seriesId: 42,
    });
    assert.deepEqual(media?.parseParams({ mediaType: "game" }), { mediaType: "game" });
    assert.throws(() => rating?.parseParams({ mediaType: "film", unsupported: true }));
    for (const mechanic of [rating, review, media]) {
      assert.deepEqual(mechanic?.parseParams({ creatorId: 5, creatorRoleIds: [3, 1, 3], includeAdaptations: true }),
        { creatorId: 5, creatorRoleIds: [1, 3], includeAdaptations: true });
      for (const params of [{ creatorId: 0 }, { creatorRoleIds: [1] }, { includeAdaptations: true },
        { creatorId: 1, seriesId: 1 }, { creatorId: 1, tagId: 1 }, { creatorId: 1, creatorRoleIds: ["1"] },
        { creatorId: 1, includeAdaptations: 1 }]) assert.throws(() => mechanic?.parseParams(params));
    }
    assert.throws(() => review?.parseParams({ seriesId: 0 }));
    assert.throws(() => media?.parseParams({ seriesId: 0 }));
    assert.deepEqual(quizCorrect?.parseParams({}), {});
    assert.deepEqual(quizCorrect?.parseParams({ mediaType: "film" }), { mediaType: "film" });
    assert.deepEqual(quizWin?.parseParams({}), {});
    assert.deepEqual(confirmedBugReports?.parseParams({}), {});
    assert.throws(() => quizCorrect?.parseParams({ seriesId: 42 }));
    assert.throws(() => quizWin?.parseParams(null));
    assert.throws(() => confirmedBugReports?.parseParams({ unsupported: true }));
    assert.deepEqual(quizCorrect?.eventTypes, ["quiz.completed", "quiz.answer.found"]);
    assert.deepEqual(quizWin?.eventTypes, ["quiz.completed", "quiz.answer.found"]);
    assert.deepEqual(confirmedBugReports?.eventTypes, ["bug-report.confirmed"]);
  });

  it("counts confirmed bug reports set-wise and routes confirmation to its author", () => {
    const catalogSource = readFileSync("src/lib/achievements/catalog.ts", "utf8");
    assert.match(catalogSource, /from \$\{bugReports\}[\s\S]*bugReports\.authorId} in \(\$\{sql\.join\(input\.authorIds/);
    assert.match(catalogSource, /bugReports\.confirmedAt} is not null/);
    assert.match(catalogSource, /group by \$\{bugReports\.authorId}/);
    assert.doesNotMatch(catalogSource, /for \(const authorId of input\.authorIds\)/);
    assert.match(achievementConsumerSource, /"bug-report\.confirmed"/);
    assert.match(achievementConsumerSource, /event\.type === "bug-report\.confirmed"[\s\S]*authorId/);
  });

  it("evaluates quiz mechanics set-wise and routes completion to its author", () => {
    const catalogSource = readFileSync("src/lib/achievements/catalog.ts", "utf8");
    assert.match(catalogSource, /from \$\{quizParticipants\}[\s\S]*authorId} in \(\$\{sql\.join\(input\.authorIds/);
    assert.match(catalogSource, /quizParticipants\.outcome} = 'correct'/);
    assert.doesNotMatch(catalogSource, /quizParticipants\.isWinner/);
    const legacyWinMechanic = catalogSource.slice(catalogSource.indexOf('code: "quiz.win.count"'));
    assert.match(legacyWinMechanic, /evaluateBatch: \(input\) => evaluateQuizCount\(/);
    assert.doesNotMatch(legacyWinMechanic, /Количество побед в квизах/);
    assert.match(catalogSource, /left join \$\{mediaItems\} on \$\{mediaItems\.id\} = \$\{quizzes\.answerMediaItemId\}/);
    assert.match(catalogSource, /mediaItems\.mediaType} = \$\{instance\.mediaType}/);
    assert.match(catalogSource, /group by \$\{quizParticipants\.authorId\}/);
    assert.doesNotMatch(catalogSource, /for \(const authorId of input\.authorIds\)/);
    assert.match(achievementConsumerSource, /"quiz\.completed"/);
    assert.match(achievementConsumerSource, /event\.type === "quiz\.completed"[\s\S]*authorId/);
  });

  it("keeps legacy quiz achievement IDs and counts every correct participant on repeated evaluation", async () => {
    const mechanic = getAchievementMechanic("quiz.win.count")!;
    const dialect = new PgDialect();
    const statements: string[] = [];
    const tx = {
      execute: async (query: SQL) => {
        statements.push(dialect.sqlToQuery(query).sql);
        return [
          { groupIndex: 0, authorId: 7, value: 3 },
          { groupIndex: 0, authorId: 8, value: 2 },
        ];
      },
    } as unknown as DbTransaction;
    const input = {
      tx,
      authorIds: [7, 8],
      instances: [{ achievementId: 41, params: {} }, { achievementId: 42, params: {} }],
    };
    const expected = [
      { achievementId: 41, authorId: 7, value: 3 },
      { achievementId: 42, authorId: 7, value: 3 },
      { achievementId: 41, authorId: 8, value: 2 },
      { achievementId: 42, authorId: 8, value: 2 },
    ];
    assert.deepEqual(await mechanic.evaluateBatch(input), expected);
    assert.deepEqual(await mechanic.evaluateBatch(input), expected);
    for (const statement of statements) {
      assert.match(statement, /"quiz_participants"\."outcome" = 'correct'/);
      assert.match(statement, /count\(\*\)/);
      assert.doesNotMatch(statement, /is_winner|attempts_remaining|update |insert /i);
    }
  });

  it("checks current published data and awards with a database uniqueness guard", () => {
    assert.match(readFileSync("src/lib/achievements/catalog.ts", "utf8"), /publicationStatus} = 'published'/);
    assert.match(achievementConsumerSource, /mediaItems\.createdByAuthorId/);
    assert.match(
      achievementConsumerSource,
      /select \$\{mediaItems\.createdByAuthorId\} as author_id from \$\{mediaItems\}/,
    );
    assert.match(achievementServiceSource, /eq\(achievements\.enabled, true\)/);
    assert.match(
      achievementServiceSource,
      /onConflictDoNothing\(\{[\s\S]*userAchievements\.authorId[\s\S]*userAchievements\.achievementLevelId/,
    );
    assert.match(mechanicsMigrationSource, /Legacy user achievement has no unambiguous achievement level/);
    assert.match(mechanicsMigrationSource, /Achievement has no mechanic mapping/);
    assert.match(mechanicsMigrationSource, /DROP COLUMN "achievement_id"/);
    assert.match(mechanicsMigrationSource, /SET "achievement_level_id" = al\."id"[\s\S]*al\."achievement_id" = ua\."achievement_id"/);
    assert.match(achievementServiceSource, /\.for\("share", \{ of: achievements \}\)/);
    assert.match(achievementQuerySource, /input\.threshold <= previousLevel\.threshold/);
  });

  it("preserves one award group across backfill continuation jobs", () => {
    assert.match(backfillSource, /const awardGroupId = input\.awardGroupId \?\? randomUUID\(\)/);
    assert.match(backfillSource, /afterAuthorId: lastAuthorId,[\s\S]*awardGroupId,[\s\S]*batchSize/);
  });

  it("polls only authenticated non-admin sessions and accepts at-most-once toast delivery", () => {
    assert.match(toastHostSource, /const POLL_INTERVAL_MS = 30_000/);
    assert.match(toastHostSource, /if \(authenticatedRef\.current\)/);
    assert.match(toastHostSource, /document\.visibilityState !== "visible"/);
    assert.match(toastHostSource, /pathname === "\/admin" \|\| pathname\.startsWith\("\/admin\/"\)/);
    assert.match(toastHostSource, /if \(isAdminRoute\) return;/);
    assert.match(toastHostSource, /group\.achievements\.map\(\(achievement\) =>/);
    assert.match(toastHostSource, /imageUrl: achievement\.imageUrl/);
    assert.match(toastHostSource, /fullToast: true/);
    assert.match(toastHostSource, /href: "\/achievements"/);
    assert.match(toastHostSource, /Получена ачивка «\$\{achievement\.name\}»/);
    assert.match(
      achievementQuerySource,
      /achievements: claimedAchievements\.map\(\(achievement\) =>[\s\S]*resolveAchievementImageUrl\(achievement\.levelImageObjectKey\)/,
    );
    assert.match(archiveToastsSource, /src=\{message\.imageUrl\}[\s\S]*unoptimized/);
    assert.match(archiveToastsSource, /hasFullToastLink[\s\S]*className="absolute inset-0/);
    assert.match(archiveToastsSource, /className="relative z-10 grid size-7[\s\S]*aria-label="Закрыть сообщение"/);
  });

  it("keeps secret achievements hidden only until they are awarded", () => {
    assert.match(schemaSource, /showWhenLocked: boolean\("show_when_locked"\)\.default\(true\)\.notNull\(\)/);
    assert.match(achievementQuerySource, /exists \([\s\S]*awarded_level\.achievement_id = \$\{achievements\.id\}[\s\S]*eq\(achievements\.enabled, true\)[\s\S]*eq\(achievements\.showWhenLocked, true\)/);
  });

  it("keeps current progress separate from the highest historical level", () => {
    assert.match(achievementQuerySource, /currentValue: valueByAchievement\.get\(presentation\.achievementId\) \?\? 0/);
    assert.match(achievementQuerySource, /awardedLevels/);
    assert.doesNotMatch(achievementQuerySource, /Math\.max\([\s\S]*currentValue/);
  });

  it("normalizes images and safely replaces assigned objects", () => {
    assert.match(achievementImageSource, /achievements\/\$\{achievementId\}\/\$\{randomUUID\(\)\}\.webp/);
    assert.match(achievementImageSource, /fit: "contain"/);
    assert.match(achievementImageSource, /alpha: 0/);
    assert.match(achievementAdminActionSource, /uploadAchievementImage[\s\S]*updateAchievementLevel[\s\S]*deleteAchievementImageBestEffort\(currentLevel\.imageObjectKey\)/);
    assert.match(achievementAdminActionSource, /catch \(error\)[\s\S]*deleteUploadedLevelImages\([\s\S]*imageResult\.uploadedObjectKey/);
  });

  it("serves only assigned images through production and local paths", () => {
    assert.match(achievementQuerySource, /achievementSettings\.lockedImageObjectKey/);
    assert.match(achievementImageRouteSource, /isAssignedAchievementImageObjectKey\(objectKey\)/);
    assert.match(achievementImageRouteSource, /process\.env\.NODE_ENV !== "development"[\s\S]*"X-Accel-Redirect"/);
    assert.match(achievementImageRouteSource, /fetchS3Object\(\{ objectKey \}\)/);
  });

  it("uses a styled image picker with preview, validation, and removal", () => {
    assert.match(achievementImagePickerSource, /fileInputName = "imageFile"[\s\S]*className="sr-only"[\s\S]*name=\{fileInputName\}/);
    assert.match(achievementImagePickerSource, /buttonVariants\(\{ size: "sm" \}\)[\s\S]*Выбрать файл/);
    assert.match(achievementImagePickerSource, /URL\.createObjectURL\(file\)/);
    assert.match(achievementImagePickerSource, /Удалить изображение/);
    assert.match(achievementImagePickerSource, /removeInputName = "removeImage"[\s\S]*name=\{removeInputName\}/);
  });

  it("generates a unique achievement code instead of asking the admin for one", () => {
    assert.doesNotMatch(achievementNewPageSource, /name="code"/);
    assert.match(
      achievementAdminActionSource,
      /generateEntityCode\(\{ name: configuration\.name, type: "achievement" \}\)/,
    );
  });

  it("keeps the catalog name on the achievement and images only on levels", () => {
    const presentationMigration = readFileSync("drizzle-archive/pre-baseline/0072_achievement_presentation_levels.sql", "utf8")
    const editPageSource = readFileSync("src/app/admin/(protected)/achievements/[id]/edit/page.tsx", "utf8")
    const levelsSource = readFileSync(
      "src/app/admin/(protected)/achievements/achievement-levels-tab.tsx",
      "utf8",
    )
    const achievementsTableSource = schemaSource.slice(
      schemaSource.indexOf("export const achievements = pgTable"),
      schemaSource.indexOf("export const achievementLevels = pgTable"),
    )
    assert.match(presentationMigration, /ALTER COLUMN "description" DROP NOT NULL/)
    assert.match(presentationMigration, /DROP COLUMN "image_object_key"/)
    assert.match(achievementsTableSource, /name: text\("name"\)\.notNull\(\)/)
    assert.match(achievementsTableSource, /description: text\("description"\),/)
    assert.doesNotMatch(achievementsTableSource, /imageObjectKey/)
    assert.match(
      schemaSource,
      /check\("achievements_description_check", sql`\$\{table\.description\} is null or btrim\(\$\{table\.description\}\) <> ''`\)/,
    )
    assert.match(achievementAdminActionSource, /if \(!name\) throw new Error\("invalid"\)/)
    assert.match(achievementAdminActionSource, /description: description \|\| null/)
    assert.match(
      achievementAdminActionSource,
      /generateEntityCode\(\{ name: configuration\.name, type: "achievement" \}\)/,
    )
    assert.doesNotMatch(achievementNewPageSource, /name="description"[^>]*required/)
    assert.doesNotMatch(editPageSource, /Базовое изображение/)
    assert.doesNotMatch(editPageSource, /AchievementImagePicker/)
    assert.match(levelsSource, /AchievementImagePicker/)
    assert.match(achievementQuerySource, /name: presentation\.levelName \?\? presentation\.name/)
    assert.match(achievementQuerySource, /description: presentation\.levelDescription \?\? presentation\.description/)
    assert.match(achievementQuerySource, /resolveAchievementImageUrl\(presentation\.levelImageObjectKey\)/)
    assert.doesNotMatch(achievementQuerySource, /achievements\.imageObjectKey/)
  })

  it("creates achievements disabled until the admin opts in", () => {
    assert.match(achievementNewPageSource, /name="enabled" value="1"/);
    assert.doesNotMatch(achievementNewPageSource, /name="enabled"[^>]*defaultChecked/);
    assert.match(
      achievementAdminActionSource,
      /if \(achievement\.enabled\) await enqueueAchievementBackfill/,
    );
  });

  it("lets the admin search published series instead of picking from a full select", () => {
    assert.match(achievementConfigurationSource, /<SearchableFranchiseSelect/);
    assert.match(achievementConfigurationSource, /emptyLabel="Без фильтра"/);
    assert.match(achievementNewPageSource, /publicationStatus === "published"/);
  });

  it("renders achievement and level lists as mobile cards and desktop tables", () => {
    const listSource = readFileSync("src/app/admin/(protected)/achievements/page.tsx", "utf8")
    const levelsSource = readFileSync(
      "src/app/admin/(protected)/achievements/achievement-levels-tab.tsx",
      "utf8",
    )
    assert.match(listSource, /grid gap-3 sm:hidden/)
    assert.match(listSource, /TableWrap className="hidden sm:block"/)
    assert.match(levelsSource, /mt-4 grid gap-3 md:grid-cols-2 xl:hidden/)
    assert.match(levelsSource, /TableWrap className="mt-4 hidden overflow-hidden xl:block"/)
    assert.match(levelsSource, /<TH>Описание<\/TH>/)
    assert.match(levelsSource, /\{level\.description \? \(/)
  });

  it("filters and paginates the admin achievement catalog in the database", () => {
    const listSource = readFileSync("src/app/admin/(protected)/achievements/page.tsx", "utf8")
    const filtersSource = readFileSync("src/app/admin/(protected)/achievements/achievement-filters-form.tsx", "utf8")
    const querySource = readFileSync("src/db/queries/achievements.ts", "utf8")
    assert.match(filtersSource, /useDebouncedSearchDraft/)
    assert.match(filtersSource, /replaceFilters\(\{ status:/)
    assert.match(filtersSource, /replaceFilters\(\{ visibility:/)
    assert.match(filtersSource, /replaceFilters\(\{ awardStatus:/)
    assert.doesNotMatch(filtersSource, /Применить/)
    assert.match(listSource, /<PaginationNav/)
    assert.match(querySource, /containsNormalizedSearchSql\(achievements\.name/)
    assert.match(querySource, /eq\(achievements\.enabled, true\)/)
    assert.match(querySource, /eq\(achievements\.showWhenLocked, false\)/)
    assert.match(querySource, /awardStatus === "awarded" \? sql`exists/)
    assert.match(querySource, /awardStatus === "unawarded" \? sql`not exists/)
    assert.match(querySource, /max\(\$\{achievementLevels\.level\}\)::int/)
    assert.match(listSource, /Получена · макс\. уровень/)
    assert.match(querySource, /limit\(ADMIN_ACHIEVEMENTS_PAGE_SIZE\)/)
    assert.match(querySource, /inArray\(achievementLevels\.achievementId, achievementIds\)/)
  });

  it("renders a vertical achievement card and shows five recent awards in the same grid", () => {
    const cardSource = readFileSync("src/components/achievements/achievement-card.tsx", "utf8")
    const recentSource = readFileSync(
      "src/components/achievements/recent-achievement-showcase.tsx",
      "utf8",
    )
    const showcaseSource = readFileSync("src/components/achievements/achievement-showcase.tsx", "utf8")
    const showcaseModelSource = readFileSync("src/lib/achievements/showcase.ts", "utf8")
    assert.match(showcaseModelSource, /ACHIEVEMENT_CARD_IMAGE_PX = 144/)
    assert.match(cardSource, /flex h-full w-full shrink-0 basis-full flex-col/)
    assert.doesNotMatch(cardSource, /aspectRatio: "2 \/ 1"/)
    assert.doesNotMatch(cardSource, /ACHIEVEMENT_CARD_WIDTH_PX/)
    assert.match(cardSource, /className="object-contain"/)
    assert.doesNotMatch(cardSource, /relative size-full overflow-hidden rounded-full/)
    assert.doesNotMatch(cardSource, /slides\.map\(/)
    assert.match(cardSource, /slide=\{slides\[Math\.min\(viewIndex, currentIndex\)\]!\}/)
    assert.match(cardSource, /formatLevel\(/)
    assert.match(cardSource, /if \(item\.levelCount <= 1\) return null/)
    assert.match(cardSource, /\$\{slide\.name\} \(\$\{level\}\)/)
    assert.match(cardSource, /slide\.awardedAt/)
    assert.match(cardSource, /formatAchievementAwardedAt\(slide\.awardedAt\)/)
    assert.match(cardSource, /line-clamp-3/)
    assert.match(cardSource, /browseAwardedLevels/)
    assert.doesNotMatch(cardSource, /onMouseLeave=/)
    assert.match(cardSource, /SWIPE_THRESHOLD_PX = 40/)
    assert.match(cardSource, /function ClampedAchievementText/)
    assert.match(cardSource, /element\.scrollHeight > element\.clientHeight \+ 1/)
    assert.match(cardSource, /title=\{isTruncated \? text \?\? undefined : undefined\}/)
    assert.match(cardSource, /onPointerDown=\{canBrowse \? \(event\) => \{/)
    assert.match(cardSource, /if \(dx < 0\) setViewIndex\(\(index\) => Math\.min\(currentIndex, \(index \?\? currentIndex\) \+ 1\)\)/)
    assert.match(recentSource, /RECENT_ACHIEVEMENT_LIMIT = 5/)
    assert.match(recentSource, /browseAwardedLevels[^>]* fillWidth[^>]* item=\{item\}/)
    assert.match(recentSource, /grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5/)
    assert.match(showcaseSource, /browseAwardedLevels fillWidth item=\{item\}/)
    assert.match(showcaseSource, /grid-cols-\[repeat\(auto-fill,minmax\(10\.5rem,1fr\)\)\]/)
  })

  it("loads production achievement images in the browser instead of the image optimizer", () => {
    const cardSource = readFileSync("src/components/achievements/achievement-card.tsx", "utf8")
    const pickerSource = readFileSync(
      "src/components/achievements/achievement-image-picker.tsx",
      "utf8",
    )
    const listSource = readFileSync("src/app/admin/(protected)/achievements/page.tsx", "utf8")
    const levelsSource = readFileSync(
      "src/app/admin/(protected)/achievements/achievement-levels-tab.tsx",
      "utf8",
    )
    assert.match(cardSource, /src=\{slide\.imageUrl\}[\s\S]*unoptimized/)
    assert.match(pickerSource, /src=\{previewUrl\} unoptimized/)
    assert.match(listSource, /src=\{item\.imageUrl\} unoptimized/)
    assert.match(levelsSource, /src=\{imageUrl\} unoptimized/)
    assert.match(archiveToastsSource, /src=\{message\.imageUrl\}[\s\S]*unoptimized/)
    assert.match(achievementImageRouteSource, /"X-Accel-Redirect"/)
    assert.match(
      readFileSync("deploy/nginx/zadrotto.conf", "utf8"),
      /location \^~ \/_achievement-images\/ \{[\s\S]*?internal;[\s\S]*?proxy_pass/,
    )
  });

  it("lets the admin disable an achievement and delete it only before anyone is awarded", () => {
    const listSource = readFileSync("src/app/admin/(protected)/achievements/page.tsx", "utf8")
    const querySource = readFileSync("src/db/queries/achievements.ts", "utf8")
    const actionSource = readFileSync(
      "src/app/admin/(protected)/achievements/actions.ts",
      "utf8",
    )
    assert.match(querySource, /hasAwards: maxAwardedLevelByAchievement\.has\(row\.id\)/)
    assert.match(querySource, /maxAwardedLevel: maxAwardedLevelByAchievement\.get\(row\.id\) \?\? null/)
    assert.match(
      querySource,
      /firstLevelImageByAchievement\.get\(row\.id\) \?\? highestLevelImageByAchievement\.get\(row\.id\) \?\? null/,
    )
    assert.match(querySource, /orderBy\(asc\(achievementLevels\.achievementId\), desc\(achievementLevels\.level\)\)/)
    assert.match(querySource, /throw new Error\("achievement-awarded"\)/)
    assert.match(actionSource, /export async function toggleAchievementAction/)
    assert.match(actionSource, /export async function deleteAchievementAction/)
    assert.match(listSource, /toggleAchievementAction/)
    assert.match(listSource, /deleteAchievementAction/)
    assert.match(listSource, /disabled=\{hasAwards\}/)
    assert.match(listSource, /Нельзя удалить: ачивку уже кто-то получил/)
  });
});
