import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const authorLayoutSource = readFileSync("src/app/author/(protected)/layout.tsx", "utf8");
const homePageSource = readFileSync("src/app/page.tsx", "utf8");
const publicHeaderSource = readFileSync("src/components/archive/public-site-header.tsx", "utf8");
const profileMenuSource = readFileSync("src/components/archive/author-avatar-menu.tsx", "utf8");
const authorProfileSource = readFileSync("src/app/users/[id]/page.tsx", "utf8");
const authorProfileHeaderSource = readFileSync("src/app/users/[id]/public-user-header.tsx", "utf8");
const reputationQuerySource = readFileSync("src/db/queries/reputation.ts", "utf8");
const levelProgressSource = readFileSync(
  "src/app/author/(protected)/author-level-progress.tsx",
  "utf8",
);

function getArchiveShellClasses(source: string) {
  const match = source.match(
    /<div className="([^"]*mx-auto[^"]*max-w-\[1480px\][^"]*)">/,
  );

  assert.ok(match, "archive shell with the site width should be present");
  return match[1].split(/\s+/);
}

describe("protected author layout", () => {
  it("uses the same outer archive shell and section spacing as the home page", () => {
    assert.match(authorLayoutSource, /<main className="archive-page /);
    const authorShellClasses = getArchiveShellClasses(authorLayoutSource);
    const homeShellClasses = getArchiveShellClasses(homePageSource);
    for (const layoutClass of ["mx-auto", "w-full", "max-w-[1480px]", "gap-3"]) {
      assert.ok(authorShellClasses.includes(layoutClass));
      assert.ok(homeShellClasses.includes(layoutClass));
    }
    assert.match(
      authorLayoutSource,
      /<section\s+className="archive-paper-surface archive-panel /,
    );
  });

  it("requires an author and renders shared public navigation above protected content", () => {
    assert.match(authorLayoutSource, /const author = await requireAuthor\(\)/);
    assert.match(authorLayoutSource, /getPublicSiteHeaderState\(author\)/);
    assert.match(authorLayoutSource, /<PublicSiteHeader \{\.\.\.headerState\.headerProps\} \/>[\s\S]*<section[^>]*>\s*\{children\}/);
    assert.doesNotMatch(authorLayoutSource, /Кабинет автора|<AuthorMobileNavMenu|<AuthorProposalsMenu/);
  });

  it("uses the shared profile menu for author navigation and logout", () => {
    assert.match(publicHeaderSource, /<AuthorAvatarMenu author=\{author\}/);
    assert.match(profileMenuSource, /aria-label="Меню профиля" aria-expanded=\{isOpen\} aria-controls=\{menuId\}/);
    assert.match(profileMenuSource, /\{isOpen \? \(\s*<nav id=\{menuId\}/);
    assert.match(profileMenuSource, /href: `\/users\/\$\{author\.id\}`, label: "Мой профиль"/);
    assert.match(profileMenuSource, /href: "\/author\/profile", label: "Настройки"/);
    assert.match(profileMenuSource, /href: "\/author\/media", label: "Предложения"/);
    assert.match(profileMenuSource, /href: "\/author\/friends", label: "Друзья"/);
    assert.match(profileMenuSource, /item\.href === "\/author\/friends" \? <NotificationBadge count=\{author\.incomingFriendRequestCount\}/);
    assert.match(profileMenuSource, /<form action=\{logoutAuthor\}/);
    assert.match(profileMenuSource, /event\.key === "Escape"[\s\S]*setIsOpen\(false\)[\s\S]*triggerRef\.current\?\.focus\(\)/);
  });

  it("shows private level progress on the author's own profile when reputation is enabled", () => {
    assert.match(authorProfileSource, /profile\.relationState === "self" \? getAuthorLevelProgress\(profile\.id\) : Promise\.resolve\(null\)/);
    assert.match(authorProfileSource, /<PublicUserHeader[\s\S]*levelProgress=\{levelProgress\}/);
    assert.match(reputationQuerySource, /getAuthorLevelProgress[\s\S]*?if \(system\?\.status !== "enabled"\) return null/);
    assert.match(authorProfileHeaderSource, /const ownProgress = profile\.relationState === "self" \? levelProgress : null/);
    assert.match(authorProfileHeaderSource, /ownProgress \? \([\s\S]*?<AuthorLevelProgress progress=\{ownProgress\}/);
    assert.match(levelProgressSource, /role="progressbar"/);
    assert.match(levelProgressSource, /Прогресс до уровня/);
    assert.match(levelProgressSource, /максимальный уровень/);
    assert.match(levelProgressSource, /Статус:[\s\S]*progress\.accessProfileName/);
  });
});
