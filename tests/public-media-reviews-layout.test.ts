import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const details = readFileSync("src/app/media-item-details.tsx", "utf8");
const reviews = readFileSync("src/app/media-item-reviews.tsx", "utf8");
const mediaPage = readFileSync("src/app/media/[code]/page.tsx", "utf8");
const reviewArticle = readFileSync("src/app/review-article.tsx", "utf8");
const reviewPage = readFileSync("src/app/reviews/[id]/page.tsx", "utf8");
const reviewPolaroidRow = readFileSync("src/app/reviews/review-polaroid-row.tsx", "utf8");
const mediaIdentity = readFileSync("src/components/archive/archive-media-item-identity.tsx", "utf8");
const globals = readFileSync("src/app/globals.css", "utf8");
const reviewQuery = readFileSync("src/db/queries/contribution-reviews.ts", "utf8");
const mainPage = readFileSync("src/app/page.tsx", "utf8");

describe("public media reviews layout", () => {
  it("hides an empty review shelf from guests and places parts before full-width reviews", () => {
    assert.match(reviews, /if \(!currentAuthor && reviews\.length === 0\) \{\s*return null/);
    assert.match(mediaPage, /reviewsSlot=\{\s*currentAuthor \|\| reviews\.length > 0 \?/);
    const archiveNote = details.indexOf("<ArchiveNote");
    const parts = details.indexOf("{partsSlot}", archiveNote);
    const reviewSlot = details.indexOf("{reviewsSlot}", parts);
    assert.ok(parts > archiveNote && reviewSlot > parts);
    assert.match(details, /w-full min-w-0 flex-col gap-8[^\"]*lg:col-span-2/);
    assert.match(details, /contents lg:order-1 lg:block lg:min-w-0 lg:col-start-1 lg:row-start-1 lg:self-baseline/);
    assert.match(details, /relative order-1 min-w-0 px-6 pt-3/);
    assert.match(details, /contents lg:relative lg:block lg:min-w-0 lg:pb-6 lg:pl-6 \$\{posterPartsSlot \? "" : "lg:pr-6"\}/);
    assert.match(details, /contents lg:col-start-2 lg:row-start-1 lg:flex lg:min-w-0 lg:flex-col lg:self-baseline/);
    assert.doesNotMatch(details, /lg:row-span-2|lg:grid-rows-\[max-content_minmax\(0,1fr\)\]/);
    assert.match(details, /adjacentShelfSlot \? \(\s*<div className="order-5/);
    assert.match(details, /order-4 flex flex-col[^`]*\$\{partsSlot \? "" : "lg:min-h-\[560px\]"\}/);
    assert.doesNotMatch(details, /order-4 flex min-h-\[560px\]/);
    assert.match(details, /className="mt-7 w-full max-w-full sm:ml-2 sm:max-w-\[420px\]"/);
    assert.match(details, /sm:max-w-\[420px\]/);
    assert.match(details, /carrierFrameSize=\{hasCarrierFrame \? "detail" : "default"\}/);
    assert.match(reviews, /aria-labelledby="reviews-heading" className="grid min-w-0 gap-1"/);
    assert.match(reviews, /grid min-w-0 grid-cols-2 gap-3 pb-3/);
    assert.doesNotMatch(reviews, /grid-cols-2 gap-3 px-1/);
  });

  it("puts up to three visible seasons under the poster, before inline reviews", () => {
    assert.match(mediaPage, /visibleParts = discographyParts\.filter\(\(part\) => part\.type !== "season" \|\| part\.number !== 0\)/);
    assert.match(mediaPage, /partsUnderPoster = visibleParts\.length > 0 && visibleParts\.length <= 3 &&\s*visibleParts\.every\(\(part\) => part\.type === "season" \|\| item\.mediaType === "music" && part\.type === "album"\)/);
    assert.match(mediaPage, /partsSlot=\{partsUnderPoster \? null : partsSection\}/);
    assert.match(mediaPage, /posterPartsSlot=\{partsUnderPoster \? partsSection : null\}/);
    assert.match(details, /sm:max-w-\[444px\] lg:mt-5 lg:w-\[444px\]/);
    assert.match(details, /posterPartsSlot \? "lg:grid-cols-\[calc\(444px_\+_2rem\)_minmax\(0,1fr\)\]"/);
    const cover = details.indexOf("<CoverSourceAttribution");
    const inlineParts = details.indexOf("{posterPartsSlot}", cover);
    const inlineReviews = details.indexOf("{!partsSlot && reviewsSlot ? (");
    const rightColumn = details.indexOf("contents lg:col-start-2 lg:row-start-1 lg:flex", inlineReviews);
    assert.ok(cover >= 0 && inlineParts > cover && inlineReviews > inlineParts && rightColumn > inlineReviews);
    assert.match(details, /\{partsSlot \? \([\s\S]*lg:col-span-2 lg:row-start-2/);
    assert.match(details, /lg:row-start-2 lg:grid lg:grid-cols-subgrid/);
    assert.match(details, /lg:col-start-2 lg:row-start-1 lg:px-8"[\s\S]*?\{entrySourcesSlot\}/);
    assert.doesNotMatch(details, /\{partsSlot \|\| reviewsSlot \?/);
  });

  it("renders three review previews and one action card", () => {
    assert.match(reviews, /reviews\.slice\(0, 3\)\.map/);
    assert.match(reviews, /<ReviewQuotePreview body=\{review\.body\} bodyPlainText=\{review\.bodyPlainText\} \/>/);
    assert.match(reviews, /<ReviewAuthorScore score=\{review\.authorScore\} \/>/);
    assert.match(reviews, /hiddenReviewsCount=\{Math\.max\(0, reviews\.length - 3\)\}/);
    assert.match(reviews, /Ещё \{hiddenReviewsCount\} мнений/);
  });

  it("opens reviews as normal links to a dedicated page", () => {
    assert.match(reviews, /<Link[\s\S]*href=\{`\/reviews\/\$\{review\.id\}`\}/);
    assert.doesNotMatch(reviews, /useSearchParams|MediaItemReviewLayer/);
    assert.doesNotMatch(mediaPage, /MediaItemReviewLayer/);
    assert.match(mediaPage, /legacyReviewId[\s\S]*redirect\(`\/reviews\/\$\{legacyReviewId\}`\)/);
    assert.match(reviewPage, /<ReviewArticle[\s\S]*mediaItemIdentity=\{/);
  });

  it("opens author login modal from the guest review action instead of the login page", () => {
    assert.match(reviews, /AuthorLoginModal/);
    assert.match(reviews, /onClick=\{\(\) => setIsLoginOpen\(true\)\}/);
    assert.match(reviews, /router\.push\(newReviewHref\)/);
    assert.doesNotMatch(reviews, /href=\{[^}]*\/author\/login/);
  });

  it("keeps the latest review cover visible on the main page", () => {
    assert.match(mainPage, /const coverUrl = review\?\.coverThumbUrl \?\? review\?\.coverUrl/);
    assert.match(mainPage, /review\.releaseYear[\s\S]*review\.authorScore !== null \? ` · \$\{formatScore\(review\.authorScore\)\} оценка автора`/);
    assert.match(reviewQuery, /getLatestPublishedReviewCard[\s\S]*authorScore: reviewAuthorScoreSql\(\)[\s\S]*leftJoin\([\s\S]*ratings\.authorId, contributions\.authorId[\s\S]*ratings\.mediaItemId, mediaItems\.id/);
    assert.match(
      mainPage,
      /aria-labelledby="main-latest-review"[\s\S]*backgroundImage: `url\(\$\{JSON\.stringify\(coverUrl\)\}\)`[\s\S]*position: "absolute"/,
    );
  });

  it("keeps the main-page review card focused on the latest review", () => {
    assert.doesNotMatch(mainPage, /href="\/reviews"[\s\S]*Смотреть всё/);
    assert.match(mainPage, /href=\{`\/reviews\/\$\{review\.id\}`\}/);
  });

  it("renders full document-sized review content and actions", () => {
    assert.match(reviewPage, /archive-page flex min-h-0 flex-1 flex-col/);
    assert.match(reviewPage, /max-w-\[1480px\] flex-1 flex-col/);
    assert.match(reviewPage, /flex min-h-0 w-full flex-1 flex-col/);
    assert.match(reviewArticle, /<div className="relative flex min-h-0 flex-1 flex-col">[\s\S]*<article className="archive-paper archive-panel[^\"]*flex-1 flex-col/);
    assert.doesNotMatch(reviewArticle, /min-h-\[calc\(100dvh/);
    assert.match(globals, /\.archive-panel\.archive-panel-overflow-visible \{\s*overflow: visible;/);
    assert.doesNotMatch(reviewArticle, />Досье</);
    assert.match(mediaIdentity, /resolveMediaItemDisplayTitles\(item\)/);
    assert.match(mediaIdentity, /aria-label="Хлебные крошки"[\s\S]*<MediaCarrierDisplayTitle title=\{displayTitle\}/);
    assert.match(mediaIdentity, /cover=\{[\s\S]*<TileRatingScope>[\s\S]*<RateableMediaItemTile/);
    assert.match(mediaIdentity, /href=\{`\/media\/\$\{item\.code\}`\}/);
    assert.match(mediaIdentity, /currentAuthorScore=\{item\.currentAuthorScore\}/);
    assert.match(mediaIdentity, /showTitle=\{false\}[\s\S]*hoverEffect=\{false\}/);
    const identityLayout = readFileSync(
      "src/components/archive/archive-media-item-identity-layout.tsx",
      "utf8",
    );
    assert.match(identityLayout, /ResizeObserver\(updateHeight\)/);
    assert.doesNotMatch(identityLayout, /ImageViewer|cursor-zoom-in|media-image-lift-trigger/);
    assert.match(identityLayout, /\{cover\}/);
    assert.match(identityLayout, /grid-cols-\[auto_minmax\(0,1fr\)\]/);
    assert.match(identityLayout, /breadcrumb[\s\S]*col-span-2[\s\S]*bodyRef[\s\S]*row-start-2[\s\S]*footer[\s\S]*col-span-2 row-start-3/);
    assert.doesNotMatch(identityLayout, /from "next\/link"|href=\{href\}/);
    assert.match(mediaIdentity, /\{displayOriginalTitle\}[\s\S]*displayAliases\.join/);
    assert.match(mediaIdentity, /<MediaItemFranchiseLinks[\s\S]*franchiseActions/);
    assert.match(reviewArticle, /<h1[\s\S]*\{review\.title\}/);
    assert.match(reviewArticle, /archive-review-paper relative flex flex-1[\s\S]*\{bodyContent\}/);
    assert.match(reviewArticle, /<div className="mt-8 w-full">[\s\S]*\{bodyContent\}/);
    assert.doesNotMatch(reviewArticle, /mt-8 max-w-4xl/);
    assert.doesNotMatch(reviewArticle, /border-t border-stone-400\/30/);
    assert.match(reviewArticle, /href=\{`\/users\/\$\{review\.authorId\}`\}[\s\S]*<Avatar/);
    assert.doesNotMatch(reviewArticle, /Оценка автора: \$\{formatScore\(review\.authorScore\)\}\/10/);
    assert.doesNotMatch(reviewArticle, /<ReviewAuthorStars score=\{review\.authorScore\}/);
    assert.match(reviewArticle, /review\.authorScore !== null[\s\S]*Оценка автора[\s\S]*formatScore\(review\.authorScore\)/);
    assert.match(globals, /\.archive-review-paper \{[\s\S]*background-color: #f7efdc;/);
    const reviewPaperStyles = globals.match(/\.archive-review-paper \{([\s\S]*?)\n\}/)?.[1] ?? "";
    assert.doesNotMatch(reviewPaperStyles, /radial-gradient|repeat-y/);
    assert.doesNotMatch(reviewPaperStyles, /rgb\(147 197 253|linear-gradient\(180deg/);
    assert.doesNotMatch(globals, /\.archive-review-paper::before/);
    assert.match(reviewArticle, /navigator\.share\(shareData\)/);
    assert.match(reviewArticle, /navigator\.clipboard\?\.writeText/);
  });

  it("aligns desktop rating skins to the content edge while preserving their width", () => {
    assert.match(
      details,
      /mt-6 hidden w-full min-w-0 max-w-\[584px\] gap-3 sm:grid sm:grid-cols-2/,
    );
  });

  it("loads only published reviews attached to visible records", () => {
    assert.match(reviewQuery, /getPublishedReviewById[\s\S]*contributions\.status, PUBLISHED_CONTRIBUTION_STATUS[\s\S]*mediaItems\.publicationStatus, PUBLISHED_PUBLICATION_STATUS[\s\S]*inArray\(mediaItems\.mediaType/);
    assert.match(reviewQuery, /authorScore: reviewAuthorScoreSql\(\)[\s\S]*\.leftJoin\([\s\S]*ratings\.authorId/);
    assert.match(reviewPage, /if \(!review\) notFound\(\)/);
    assert.match(reviewArticle, /href=\{`\/media\/\$\{review\.mediaItemCode\}`\}/);
  });

  it("replaces adjacent navigation with responsive related review rows", () => {
    assert.doesNotMatch(reviewQuery, /getPublishedReviewNavigation/);
    assert.doesNotMatch(reviewArticle, /Предыдущая рецензия|Следующая рецензия/);
    assert.match(reviewQuery, /getOtherPublishedReviewCardsForMediaItem[\s\S]*contributions\.primaryMediaItemId[\s\S]*orderBy\(sql`random\(\)`\)/);
    assert.match(reviewQuery, /getOtherPublishedReviewCardsByAuthor[\s\S]*contributions\.authorId[\s\S]*accessibleMediaTypeCodes/);
    assert.equal(reviewQuery.match(/\.orderBy\(sql`random\(\)`\)/g)?.length, 2);
    assert.match(reviewArticle, /Еще рецензии на[\s\S]*<ReviewPolaroidRow mobileScrollable reviews=\{otherMediaItemReviews\} variant="paper"/);
    assert.match(reviewArticle, /Еще рецензии автора[\s\S]*<ReviewPolaroidRow[\s\S]*mobileScrollable[\s\S]*reviews=\{otherAuthorReviews\}[\s\S]*showMediaItemTitle[\s\S]*variant="paper"/);
    assert.match(reviewArticle, /Еще рецензии автора[\s\S]*href=\{`\/reviews\?author=\$\{review\.authorId\}`\}/);
    assert.match(reviewPolaroidRow, /auto-cols-\[calc\(\(100%_-_0\.75rem\)\/2\)\][\s\S]*overflow-x-auto[\s\S]*\[scrollbar-width:none\]/);
    assert.match(reviewPolaroidRow, /reviews\.slice\(0, mobileScrollable \? 5 : visibleCardCount\)/);
    assert.match(reviewPolaroidRow, /PAPER_REVIEW_CARD_WIDTH = 200/);
    assert.equal(reviewPage.match(/limit: 5/g)?.length, 2);
    assert.match(reviews, /resolveMediaItemDisplayTitles\(\{ title: review\.mediaItemTitle[\s\S]*aliases: review\.mediaItemAliases/);
    assert.match(reviews, /showMediaItemTitle && review\.mediaItemTitle[\s\S]*\{mediaItemTitle\}/);
    assert.match(reviewPage, /getMediaItemByCode[\s\S]*MediaItemFranchiseSuggestionDialog[\s\S]*triggerTooltipPortal/);
  });
});
