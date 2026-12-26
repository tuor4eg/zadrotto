import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (file: string) => readFileSync(file, "utf8");
const headerSource = read("src/components/archive/public-site-header.tsx");
const headerStateSource = read("src/lib/archive/public-site-header.ts");
const footerLayerSource = read("src/components/archive/public-site-footer-layer.tsx");
const rootLayoutSource = read("src/app/layout.tsx");
const mainPageSource = read("src/app/page.tsx");
const archivePageSource = read("src/app/archive/page.tsx");
const globalsSource = read("src/app/globals.css");

const publicPages = [
  "src/app/page.tsx", "src/app/archive/page.tsx", "src/app/series/page.tsx", "src/app/genres/page.tsx",
  "src/app/collections/page.tsx", "src/app/collections/[slug]/collection-page-view.tsx",
  "src/app/media/[code]/page.tsx",   "src/app/reviews/page.tsx", "src/app/reviews/[id]/page.tsx",
  "src/app/achievements/page.tsx",
  "src/app/users/[id]/page.tsx",
  "src/app/users/[id]/achievements/page.tsx",
  "src/app/about/page.tsx", "src/app/help/page.tsx", "src/app/rules/page.tsx",
  "src/app/privacy/page.tsx",
];

const excludedPages = [
  "src/app/admin/(protected)/layout.tsx",
  "src/app/author/login/page.tsx", "src/app/author/register/page.tsx",
  "src/app/author/forgot-password/page.tsx", "src/app/author/reset-password/page.tsx",
  "src/app/admin/login/page.tsx",
];

describe("public site header", () => {
  it("keeps header typography consistent in the archive and on profiles", () => {
    for (const source of [headerSource, read("src/app/catalog-header-controls.tsx")]) {
      assert.match(source, /text-\[17px\] placeholder-shown:pr-1 lg:text-\[13px\]/);
    }
    assert.match(globalsSource, /\.public-site-header \{\s*font-family: Arial, Helvetica, sans-serif/);
    assert.match(headerSource, /data-seasonal-brand="" className="font-mono text-\[13px\] font-semibold/);
    assert.equal(headerSource.match(/text-\[11px\] (?:uppercase )?tracking-\[0.12em\]/g)?.length, 3);
    assert.equal(headerSource.match(/text-\[13px\] (?:uppercase )?tracking-wide/g)?.length, 3);
  });

  it("owns the common brand, navigation, search, and author actions", () => {
    assert.match(headerSource, /src="\/site-logo\.png"/);
    assert.match(headerSource, /width=\{60\}[\s\S]*height=\{60\}[\s\S]*className="size-\[60px\] object-contain"/);
    assert.match(headerSource, /<header className="[^"]*flex-col[^"]*lg:h-14[^"]*lg:flex-row[^"]*"/);
    assert.match(headerSource, /aria-label=\{isMenuOpen \? "Закрыть меню" : "Открыть меню"\}/);
    assert.match(headerSource, /id="public-header-mobile-menu"[\s\S]*MENU_ITEMS/);
    assert.match(headerSource, /document\.addEventListener\("pointerdown", handlePointerDown\)/);
    assert.match(headerSource, /!menuButtonRef\.current\?\.contains\(target\) && !menuRef\.current\?\.contains\(target\)/);
    assert.match(headerSource, />\s*Гикотека\s*</);
    for (const [href, label] of [["/archive", "Архив"], ["/series", "Серии"], ["/collections", "Подборки"], ["/tier-lists", "Тир-листы"], ["/reviews", "Рецензии"]]) {
      assert.match(headerSource, new RegExp(`href: "${href}"[^}]*label: "${label}"`));
    }
    assert.match(headerSource, /max-w-\[1480px\]/);
    assert.match(headerSource, /public-site-header z-\[70\]/);
    assert.match(headerSource, /<form[\s\S]*action="\/archive"[\s\S]*method="get"[\s\S]*role="search"/);
    assert.match(headerSource, /id="public-header-search"[\s\S]*className="archive-control-surface h-9/);
    assert.match(headerSource, /showAchievements[\s\S]*href: "\/achievements"[\s\S]*label: "Ачивки"/);
    assert.match(headerSource, /isDemo/);
    assert.match(headerSource, /Демо-режим/);
    assert.match(headerSource, /Данные хранятся только на устройстве/);
    assert.match(headerSource, /авторизуйтесь чтобы не потерять их/);
    assert.doesNotMatch(headerSource, /NotificationBell/);
    assert.match(headerSource, /href="\/admin"[\s\S]*<AuthorAvatarMenu/);
    assert.match(headerSource, /aria-label="Открыть текущий квиз"/);
    assert.match(headerSource, /AUTHOR_RATING_TONE_CLASS_NAMES\.good/);
    assert.match(headerSource, /<QuizModal/);
    assert.match(headerSource, /\{author \? \([\s\S]*aria-label="Открыть текущий квиз"/);
    assert.match(headerSource, /participant=\{currentQuizParticipant\}[\s\S]*quiz=\{quiz\?\.quiz \?\? null\}/);
    assert.match(headerSource, /href="\/admin"[\s\S]*Открыть текущий квиз[\s\S]*<AuthorAvatarMenu/);
    assert.match(
      headerSource,
      /href="\/admin"[\s\S]*className="relative grid size-9[^"]*rounded-full/,
    );
    assert.match(
      read("src/components/archive/author-avatar-menu.tsx"),
      /className="relative grid size-9[^"]*rounded-full[\s\S]*className="size-9 text-xs"/,
    );
    assert.match(headerSource, /href="\/admin"[\s\S]*NotificationBadge[\s\S]*count=\{adminNotificationCount\}/);
  });

  it("opens guest login in one modal and refreshes after success", () => {
    assert.match(headerSource, /onClick=\{\(\) => setIsLoginOpen\(true\)\}/);
    assert.match(
      headerSource,
      /aria-label="Войти"[\s\S]*className="grid size-9[^\"]*border border-stone-200 bg-white/,
    );
    assert.match(headerSource, /createPortal\([\s\S]*<AuthorLoginModal/);
    assert.match(headerSource, /onSuccess=\{\(\) => \{[\s\S]*router\.refresh\(\)/);
    assert.equal((headerSource.match(/<AuthorLoginModal/g) ?? []).length, 1);
    assert.doesNotMatch(headerSource, /href=[{"']*\/author\/login/);
  });

  it("loads all shared session state once", () => {
    assert.match(headerStateSource, /getCurrentAuthor\(\)/);
    assert.match(headerStateSource, /getCurrentAdminUser\(\)/);
    assert.match(headerStateSource, /getSubmittedModerationRequestCountForAdmin\(\)/);
    assert.match(headerStateSource, /getActiveQuiz\(\)/);
    assert.match(headerStateSource, /getActiveQuizParticipantState\(author\.id\)/);
    assert.match(headerStateSource, /quiz: activeQuiz[\s\S]*participant: activeQuizParticipant\?\.quizId === activeQuiz\.id/);
    assert.match(headerStateSource, /adminUser\s*\?\s*getSubmittedModerationRequestCountForAdmin\(\)\s*:\s*Promise.resolve\(0\)/);
    assert.match(headerStateSource, /headerProps:[\s\S]*avatarObjectKey: author\.avatarObjectKey, name: author\.name/);
    assert.match(archivePageSource, /<PublicSiteHeader\s+\{\.\.\.headerState\.headerProps\}/);
  });

  it("is mounted on every public page and excluded from private and auth shells", () => {
    for (const file of publicPages) {
      const source = read(file);
      assert.match(source, /<PublicSiteHeader\b/, `${file} must render PublicSiteHeader`);
      assert.match(source, /getPublicSiteHeaderState/, `${file} must load shared header state`);
    }
    for (const file of excludedPages) {
      assert.doesNotMatch(read(file), /PublicSiteHeader/, `${file} must keep its own shell`);
    }
    assert.match(read("src/app/author/(protected)/layout.tsx"), /<PublicSiteHeader\b/);
  });

  it("uses the main-page spacing between the header and primary content", () => {
    for (const file of [
      "src/app/page.tsx",
      "src/app/archive/page.tsx",
      "src/app/series/page.tsx",
      "src/app/collections/page.tsx",
      "src/app/collections/[slug]/collection-page-view.tsx",
      "src/app/reviews/page.tsx",
      "src/app/achievements/page.tsx",
    ]) {
      assert.match(
        read(file),
        /max-w-\[1480px\][^"\n]*flex-col gap-3/,
        `${file} must use the shared 0.75rem content gap`,
      );
    }
  });

  it("replaces the legacy header implementations", () => {
    assert.equal(existsSync("src/components/archive/archive-site-header.tsx"), false);
    assert.equal(existsSync("src/app/catalog-sticky-header.tsx"), false);
    assert.equal(existsSync("src/app/main/main-header.tsx"), false);
  });

  it("mounts one shared footer layer on public routes only", () => {
    assert.match(rootLayoutSource, /<PublicSiteFooterLayer \/>/);
    assert.match(rootLayoutSource, /<AnalyticsConsentLayer \/>/);
    assert.match(footerLayerSource, /public-site-footer-layer/);
    assert.match(footerLayerSource, /<ArchiveSiteFooter \/>/);
    assert.match(footerLayerSource, /max-w-\[1480px\]/);
    assert.match(footerLayerSource, /usesPublicSiteShell/);
    assert.match(read("src/lib/archive/public-site-shell.ts"), /"\/admin"[\s\S]*"\/author"/);
    assert.doesNotMatch(mainPageSource, /<ArchiveSiteFooter \/>/);
    assert.match(
      read("src/components/archive/archive-site-footer.tsx"),
      /18\+ · В отдельных статьях, мнениях и описаниях может встречаться ненормативная лексика/,
    );
    assert.match(read("src/components/archive/archive-site-footer.tsx"), /<AnalyticsSettingsButton \/>/);
    assert.match(
      globalsSource,
      /\.archive-page:has\(\+ \.public-site-footer-layer\) \{\s*flex: 1 0 auto;\s*min-height: 0;/,
    );
    assert.match(
      globalsSource,
      /archive-page:not\(\.archive-catalog-page\):has\(\.public-site-header\) \{[\s\S]*padding-bottom: 0\.75rem;/,
    );
    assert.doesNotMatch(
      globalsSource,
      /archive-page:not\(\.archive-catalog-page\):has\(\.public-site-header\) \{\s*padding-bottom: (?:1\.25|1\.75)rem;/,
    );
  });
});
