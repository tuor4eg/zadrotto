import { buildPublicPageMetadata, SITE_DESCRIPTION } from "@/lib/seo/metadata";
import { resolveMediaItemDisplayTitles } from "@/lib/media/display-titles";
import Link from "next/link";
import Image from "next/image";
import { Suspense } from "react";
import { Layers3, MessageSquareQuote, Sparkles, Star, Trophy } from "lucide-react";

import { getLatestAwardedAchievement } from "@/db/queries/achievements";
import { PublicSiteHeader } from "@/components/archive/public-site-header";
import { StartDemoHistoryButton } from "@/components/user-state/start-demo-history-button";
import { DemoHomeIntro } from "@/components/user-state/demo-home-intro";
import { HomeIntroHero } from "@/components/user-state/home-intro-hero";
import { getAuthorDigitalProfile } from "@/db/queries/author-digital-profile";
import type { MainPageMediaItem } from "@/db/queries/main-page";
import {
  getAuthorReviewSummary,
  getLatestPublishedReviewCard,
} from "@/db/queries/contribution-reviews";
import { getFeedPage, getFeedMediaTiles } from "@/db/queries/feed";
import { getRandomPublishedFranchisePreview } from "@/db/queries/franchises";
import { getEffectiveMediaTypeOptions } from "@/db/queries/media-types";
import { getPublishedEditorialCollections } from "@/db/queries/editorial-collections";
import { getMediaItemTilesByIds } from "@/db/queries/media-item-tiles";
import { getAuthorPublishedMediaItemCount } from "@/db/queries/media-items";
import { getAuthorRatingSummary } from "@/db/queries/ratings";
import {
  getActiveQuiz,
  getAuthorQuizStatistics,
} from "@/db/queries/quizzes";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";
import { formatRelativeArchiveDate } from "@/lib/archive/relative-date";
import { getDailyDossier } from "@/lib/main-page/daily-dossier";
import {
  buildHomeHeroStatisticItems,
  buildHomeResearchSnapshotFromAuthor,
  getHomeResearchMessage,
} from "@/lib/main-page/home-research-snapshot";
import { formatRatingsCount, formatScore } from "@/lib/ratings/score";

import { AdaptiveReviewExcerpt } from "./main/adaptive-review-excerpt";
import { ArchiveFeed } from "./main/archive-feed";
import { HomeCollectionsRow } from "./main/home-collections-row";
import { ArchiveRiddle } from "./main/archive-riddle";
import { HomeAuthorStatisticsWithDemo } from "@/components/user-state/home-author-statistics-with-demo";
import {
  RandomFranchiseSection,
  RandomFranchiseSectionFallback,
} from "./main/random-franchise-section";

export const dynamic = "force-dynamic";

type PublishedCollection = Awaited<ReturnType<typeof getPublishedEditorialCollections>>[number];

function EditorialCollectionsStrip({ collections }: { collections: PublishedCollection[] }) {
  if (collections.length === 0) return null;

  return <section className="archive-paper archive-panel overflow-hidden p-3 sm:p-4" data-seasonal-surface="collections" aria-labelledby="main-collections-title">
    <div className="mb-3 flex items-center justify-between gap-4">
      <h2 id="main-collections-title" className="flex items-center gap-2 media-carrier-font-pc-steam text-2xl leading-none text-stone-950"><Layers3 className="size-5 text-red-950/70" aria-hidden="true" />Подборки</h2>
      <Link href="/collections" className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-stone-600 hover:text-red-950">Смотреть всё →</Link>
    </div>
    <HomeCollectionsRow>
      {collections.map((collection) => <Link key={collection.id} href={`/collections/${collection.slug}`} className="group relative block aspect-video w-[15rem] shrink-0 overflow-hidden rounded-lg border border-white/10 bg-stone-900 shadow-md sm:w-[18rem] lg:w-full">
        {collection.coverUrl ? <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={collection.coverUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        </> : <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(135deg,#44403c,#1c1917)]" />}
        <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
        <span className="absolute inset-x-0 bottom-0 p-3 text-white">
          <span className="block truncate text-lg font-semibold leading-tight drop-shadow">{collection.title}</span>
          <span className="mt-1 block truncate font-mono text-[10px] uppercase tracking-[0.1em] text-stone-300">{collection.itemsCount} записей · {collection.authorName ?? "Редакция"}</span>
        </span>
      </Link>)}
    </HomeCollectionsRow>
  </section>;
}

function RecommendationRating({ item }: { item: MainPageMediaItem }) {
  const starRating = (item.averageScore ?? 0) / 20;

  return (
    <div className="mt-4 flex items-end gap-3">
      <strong className="font-mono text-3xl leading-none tabular-nums text-stone-950">
        {formatScore(item.averageScore)}
      </strong>
      <div>
        <div className="flex gap-0.5 text-amber-700" aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => {
            const fillPercent = Math.max(0, Math.min(100, (starRating - index) * 100));

            return (
              <span key={index} className="relative size-4">
                <Star className="absolute inset-0 size-4 text-stone-400/60" />
                <span className="absolute inset-0 overflow-hidden" style={{ width: `${fillPercent}%` }}>
                  <Star className="size-4 fill-current" />
                </span>
              </span>
            );
          })}
        </div>
        <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-stone-600">
          {formatRatingsCount(item.ratingsCount)}
        </p>
      </div>
    </div>
  );
}

function DailyRecommendation({
  item,
  mediaTypeName,
}: {
  item: MainPageMediaItem | null;
  mediaTypeName: string | null;
}) {
  const coverUrl = item?.coverThumbUrl ?? item?.coverUrl;

  return (
    <section
      className="archive-paper archive-panel group relative flex min-h-[280px] flex-col overflow-hidden p-3 sm:p-4 lg:h-[280px] lg:min-h-0"
      data-seasonal-surface="daily" aria-labelledby="main-daily-recommendation"
    >
      {item ? (
        <Link
          href={`/media/${item.code}`}
          aria-label={`Открыть досье «${resolveMediaItemDisplayTitles(item).displayTitle}»`}
          className="inset-0 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-stone-950"
          style={{ position: "absolute", zIndex: 20 }}
        />
      ) : null}
      {coverUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={coverUrl}
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-contain object-right md:hidden"
            style={{
              position: "absolute",
              opacity: 0.25,
              maskImage: "linear-gradient(to right, transparent 38%, rgba(0,0,0,.08) 48%, rgba(0,0,0,.3) 62%, rgba(0,0,0,.65) 78%, rgba(0,0,0,.92) 94%, #000 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 38%, rgba(0,0,0,.08) 48%, rgba(0,0,0,.3) 62%, rgba(0,0,0,.65) 78%, rgba(0,0,0,.92) 94%, #000 100%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none hidden w-[48%] bg-cover bg-center md:block"
            style={{
              backgroundImage: `url(${JSON.stringify(coverUrl)})`,
              height: "100%",
              maskImage: "linear-gradient(to right, transparent 0%, rgba(0,0,0,.08) 18%, rgba(0,0,0,.3) 38%, rgba(0,0,0,.65) 62%, rgba(0,0,0,.92) 82%, #000 100%)",
              position: "absolute",
              right: 0,
              top: 0,
              WebkitMaskImage: "linear-gradient(to right, transparent 0%, rgba(0,0,0,.08) 18%, rgba(0,0,0,.3) 38%, rgba(0,0,0,.65) 62%, rgba(0,0,0,.92) 82%, #000 100%)",
            }}
          />
        </>
      ) : null}

      <div className="relative z-10 flex w-full flex-1 flex-col md:max-w-[72%]">
        <div className="flex shrink-0 items-start gap-2 md:h-8">
          <Sparkles aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-red-950/70" />
          <h2 id="main-daily-recommendation" className="media-carrier-font-pc-steam text-2xl leading-none text-stone-950">
            Рекомендуем сегодня
          </h2>
        </div>
        <p className="mt-1 shrink-0 text-sm leading-6 text-stone-600 md:h-8">
          Высоко оценённая находка из нашей коллекции
        </p>

        {item ? (
          <div className="flex flex-1 flex-col pt-1">
            <h3 className="media-carrier-font-pc-steam text-2xl leading-tight text-stone-950">{resolveMediaItemDisplayTitles(item).displayTitle}</h3>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-stone-600">
              {mediaTypeName ?? item.mediaType}
              {item.releaseYear ? ` · ${item.releaseYear}` : ""}
            </p>
            <RecommendationRating item={item} />
          </div>
        ) : (
          <p className="flex-1 pt-3 font-mono text-xs uppercase tracking-wider text-stone-500 md:max-w-xs">
            Рекомендация появится вместе с подходящей записью.
          </p>
        )}
      </div>
    </section>
  );
}

type LatestReviewCard = Awaited<ReturnType<typeof getLatestPublishedReviewCard>>;

function LatestReview({
  mediaTypeName,
  review,
}: {
  mediaTypeName: string | null
  review: LatestReviewCard
}) {
  const coverUrl = review?.coverThumbUrl ?? review?.coverUrl

  return (
    <section
      className="archive-paper archive-panel group relative flex min-h-[280px] flex-col overflow-hidden p-3 sm:p-4 lg:h-[280px] lg:min-h-0"
      data-seasonal-surface="review" aria-labelledby="main-latest-review"
    >
      {coverUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={coverUrl}
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-contain object-right md:hidden"
            style={{
              position: "absolute",
              opacity: 0.25,
              maskImage: "linear-gradient(to right, transparent 38%, rgba(0,0,0,.08) 48%, rgba(0,0,0,.3) 62%, rgba(0,0,0,.65) 78%, rgba(0,0,0,.92) 94%, #000 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 38%, rgba(0,0,0,.08) 48%, rgba(0,0,0,.3) 62%, rgba(0,0,0,.65) 78%, rgba(0,0,0,.92) 94%, #000 100%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none hidden w-[48%] bg-cover bg-center md:block"
            style={{
              backgroundImage: `url(${JSON.stringify(coverUrl)})`,
              height: "100%",
              maskImage: "linear-gradient(to right, transparent 0%, rgba(0,0,0,.08) 18%, rgba(0,0,0,.3) 38%, rgba(0,0,0,.65) 62%, rgba(0,0,0,.92) 82%, #000 100%)",
              position: "absolute",
              right: 0,
              top: 0,
              WebkitMaskImage: "linear-gradient(to right, transparent 0%, rgba(0,0,0,.08) 18%, rgba(0,0,0,.3) 38%, rgba(0,0,0,.65) 62%, rgba(0,0,0,.92) 82%, #000 100%)",
            }}
          />
        </>
      ) : null}

      <div className="relative z-10 flex w-full flex-1 flex-col">
        <div className="flex shrink-0 items-start gap-2 md:h-8">
          <div className="flex min-w-0 items-center gap-2">
            <MessageSquareQuote aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-red-950/70" />
            <h2 id="main-latest-review" className="media-carrier-font-pc-steam text-2xl leading-none text-stone-950">
              Мнение из архива
            </h2>
          </div>
        </div>

        {review ? (
          <Link
            href={`/reviews/${review.id}`}
            className="mt-1 flex min-h-0 flex-1 flex-col rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950"
            aria-label={`Читать рецензию на «${resolveMediaItemDisplayTitles({ title: review.mediaItemTitle, aliases: review.mediaItemAliases, originalTitle: review.mediaItemOriginalTitle }).displayTitle}»`}
          >
            <div className="flex min-h-0 w-full flex-1 flex-col md:max-w-[72%]">
              <p className="shrink-0 text-sm leading-6 text-stone-600 md:h-8">
                Свежая рецензия одного из наших авторов
              </p>
              <div className="flex min-h-0 flex-1 flex-col pt-1">
                <h3 className="media-carrier-font-pc-steam shrink-0 text-xl leading-tight text-stone-950">
                  {resolveMediaItemDisplayTitles({ title: review.mediaItemTitle, aliases: review.mediaItemAliases, originalTitle: review.mediaItemOriginalTitle }).displayTitle}
                </h3>
                <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-stone-600">
                  {mediaTypeName ?? review.mediaType}
                  {review.partLabel ? ` · ${review.partLabel}` : ""}
                  {review.releaseYear ? ` · ${review.releaseYear}` : ""}
                  {review.authorScore !== null ? ` · ${formatScore(review.authorScore)} оценка автора` : ""}
                </p>
                <AdaptiveReviewExcerpt text={review.excerpt} />
                <p className="mt-3 shrink-0 text-xs text-stone-600">— {review.authorName}</p>
              </div>
            </div>
          </Link>
        ) : (
          <>
            <p className="mt-1 shrink-0 text-sm leading-6 text-stone-600 md:h-8">
              Свежая рецензия одного из наших авторов
            </p>
            <p className="flex-1 pt-3 font-mono text-xs uppercase tracking-wider text-stone-500 md:max-w-xs">
              Рецензия появится после первой публикации.
            </p>
          </>
        )}
      </div>
    </section>
  )
}


export const metadata = {
  ...buildPublicPageMetadata("/", "Гикотека — личный архив фильмов, игр и книг", SITE_DESCRIPTION),
  title: { absolute: "Гикотека — личный архив фильмов, игр и книг" },
};

export default async function MainPage() {
  const headerState = await getPublicSiteHeaderState();
  const author = headerState.author;
  const [activeQuiz, dailyDossier, mediaTypes, editorialCollections] = await Promise.all([
    author ? Promise.resolve(headerState.headerProps.quiz?.quiz ?? headerState.activeQuiz) : getActiveQuiz(),
    getDailyDossier(author?.id),
    getEffectiveMediaTypeOptions(author?.id),
    getPublishedEditorialCollections(5),
  ]);
  const dailyDossierMediaTypeName = dailyDossier
    ? mediaTypes.find((mediaType) => mediaType.code === dailyDossier.mediaType)?.name ?? null
    : null;
  const enabledMediaTypeCodes = mediaTypes
    .filter((mediaType) => mediaType.isEnabled)
    .map((mediaType) => mediaType.code);
  const randomFranchisePromise = getRandomPublishedFranchisePreview({
    currentAuthorId: author?.id,
    enabledMediaTypeCodes,
  });
  const activeQuizParticipant = headerState.activeQuizParticipant;
  const [latestReview, archiveFeed, authorHeroStatistics] = await Promise.all([
    getLatestPublishedReviewCard(enabledMediaTypeCodes),
    getFeedPage({ publicOnly: true, pageSize: 6, groupMedia: true, authorId: author?.id, mediaTypeCodes: enabledMediaTypeCodes })
      .then(page => page.items),
    author ? Promise.all([
        getAuthorDigitalProfile(author.id, enabledMediaTypeCodes),
        getAuthorRatingSummary(author.id, enabledMediaTypeCodes),
        getAuthorReviewSummary(author.id, enabledMediaTypeCodes),
        getAuthorPublishedMediaItemCount(author.id, enabledMediaTypeCodes),
        getLatestAwardedAchievement(author.id),
        getAuthorQuizStatistics(author.id),
      ]).then(([digitalProfile, ratingSummary, reviewSummary, contributionCount, latestAchievement, quizStatistics]) => ({
        averageScore: ratingSummary.averageScore,
        contributionCount,
        digitalProfile,
        latestAchievement,
        latestRating: ratingSummary.latestRatings[0] ?? null,
        ratingSummary,
        ratingsCount: ratingSummary.ratingsCount,
        reviewCount: reviewSummary.reviewsCount,
        quizTotalPoints: quizStatistics.totalPoints,
      }))
      : Promise.resolve(null),
  ]);
  const latestRating = authorHeroStatistics?.latestRating;
  const [archiveFeedTiles, latestAcquaintanceItems] = await Promise.all([
    getFeedMediaTiles(archiveFeed, author?.id),
    author && latestRating
      ? getMediaItemTilesByIds([latestRating.mediaItemId], author.id)
      : Promise.resolve([]),
  ]);
  const latestAcquaintanceItem = latestAcquaintanceItems[0] ?? null;
  const latestReviewMediaTypeName = latestReview
    ? mediaTypes.find((mediaType) => mediaType.code === latestReview.mediaType)?.name ?? null
    : null;
  const latestAcquaintanceTitle = latestAcquaintanceItem
    ? resolveMediaItemDisplayTitles(latestAcquaintanceItem).displayTitle
    : "";
  const latestAcquaintance = latestAcquaintanceItem && authorHeroStatistics?.latestRating
    ? {
        code: latestAcquaintanceItem.code,
        coverUrl: latestAcquaintanceItem.coverThumbUrl ?? latestAcquaintanceItem.coverUrl,
        score: authorHeroStatistics.latestRating.score,
        title: authorHeroStatistics.latestRating.partLabel ? `${latestAcquaintanceTitle} — ${authorHeroStatistics.latestRating.partLabel}` : latestAcquaintanceTitle,
        updatedAt: authorHeroStatistics.latestRating.updatedAt,
      }
    : null;
  const authorResearchSnapshot = authorHeroStatistics && author
    ? buildHomeResearchSnapshotFromAuthor({
        authorId: author.id,
        averageScore: authorHeroStatistics.averageScore,
        contributionCount: authorHeroStatistics.contributionCount,
        digitalProfile: authorHeroStatistics.digitalProfile,
        ratingsCount: authorHeroStatistics.ratingsCount,
        reviewCount: authorHeroStatistics.reviewCount,
      })
    : null;
  const authorHeroStatisticItems = authorResearchSnapshot && authorHeroStatistics
    ? [
        ...buildHomeHeroStatisticItems(authorResearchSnapshot),
        ...(authorHeroStatistics.quizTotalPoints > 0
          ? [{
              icon: "quiz" as const,
              label: "Очков за квизы",
              value: authorHeroStatistics.quizTotalPoints.toLocaleString("ru-RU"),
            }]
          : []),
      ]
    : [];
  const researchMessage = authorResearchSnapshot
    ? getHomeResearchMessage(authorResearchSnapshot)
    : null;
  const hasLatestActivity = Boolean(
    author
    && authorHeroStatisticItems.length > 0
    && (latestAcquaintance || authorHeroStatistics?.latestAchievement),
  );

  return (
    <main className="archive-page min-h-screen px-3 pb-3 pt-3 text-stone-950 sm:px-5 sm:pb-5 lg:px-7 lg:pb-7">
      <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-3">
        <PublicSiteHeader {...headerState.headerProps} />
        <div className={hasLatestActivity ? "grid gap-3 lg:grid-cols-[minmax(0,1fr)_17.75rem]" : undefined}>
          <section
            className="archive-paper archive-panel flex items-center overflow-hidden px-4 py-6 sm:px-5 lg:py-7"
            data-seasonal-surface="intro" aria-labelledby="main-intro-title"
          >
          <Image
            src="/back_archieve.png"
            alt=""
            fill
            sizes="(max-width: 1023px) 100vw, 1px"
            className="z-0 object-cover object-right lg:hidden"
            style={{ opacity: 0.25 }}
          />
          <div
            aria-hidden="true"
            className="hidden lg:block"
            style={{
              backgroundImage: "url('/back_archieve.png')",
              backgroundPosition: "right center",
              backgroundRepeat: "no-repeat",
              backgroundSize: "auto 100%",
              aspectRatio: "2 / 1",
              height: "100%",
              maskImage:
                "linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.05) 18%, rgba(0, 0, 0, 0.22) 38%, rgba(0, 0, 0, 0.55) 56%, rgba(0, 0, 0, 0.84) 72%, #000 86%, #000 100%)",
              position: "absolute",
              right: 0,
              top: 0,
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.05) 18%, rgba(0, 0, 0, 0.22) 38%, rgba(0, 0, 0, 0.55) 56%, rgba(0, 0, 0, 0.84) 72%, #000 86%, #000 100%)",
              zIndex: 0,
            }}
          />
          <div className="relative z-20 w-full">
          {author && researchMessage && authorHeroStatisticItems.length > 0 ? (
            <HomeIntroHero
              message={researchMessage}
              statisticItems={authorHeroStatisticItems}
            />
          ) : (
            <DemoHomeIntro
              fallback={(
                <div className="max-w-2xl">
                  <h1
                    id="main-intro-title"
                    className="media-carrier-font-pc-steam text-2xl leading-tight tracking-tight text-stone-950 sm:text-4xl lg:text-5xl"
                  >
                    Гикотека — твой личный архив
                  </h1>
                  <p className="mt-4 max-w-xl text-sm leading-6 text-stone-700 sm:text-lg sm:leading-7">
                    Фильмы, игры, книги, комиксы и другие произведения — в одном месте. Ставь оценки, пиши рецензии, собирай тематические подборки, следи за сериями и открывай новые миры.
                  </p>
                  <StartDemoHistoryButton
                    className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-stone-900 px-5 font-mono text-[10px] uppercase tracking-[0.12em] text-stone-50 transition-colors hover:bg-red-950 sm:text-xs"
                  />
                </div>
              )}
            />
          )}
          </div>
          </section>
          {hasLatestActivity ? (
            <aside
              className={`archive-paper archive-panel w-full p-4 text-left text-stone-950 lg:p-5 ${latestAcquaintance && authorHeroStatistics?.latestAchievement ? "grid grid-rows-[auto_minmax(0,1fr)]" : "flex flex-col justify-center"}`}
              data-seasonal-surface="activity" aria-label="Последняя активность"
            >
              {latestAcquaintance ? (
                <div className={`flex w-full flex-col items-start justify-center ${authorHeroStatistics?.latestAchievement ? "pb-5" : ""}`}>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-stone-600">
                    Последняя оценка
                  </p>
                  <Link href={`/media/${latestAcquaintance.code}`} className="mt-2 flex w-full min-w-0 items-center gap-4">
                    {latestAcquaintance.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={latestAcquaintance.coverUrl}
                        alt=""
                        className="h-28 w-20 shrink-0 rounded object-cover shadow-lg lg:h-32 lg:w-[5.5rem]"
                      />
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className="media-carrier-font-pc-steam line-clamp-2 [overflow-wrap:anywhere] text-xl leading-tight" title={latestAcquaintance.title}>
                        {latestAcquaintance.title}
                      </span>
                      <span className="mt-1 block text-sm text-stone-600">
                        Оценка {formatScore(latestAcquaintance.score)} · {formatRelativeArchiveDate(latestAcquaintance.updatedAt)}
                      </span>
                    </span>
                  </Link>
                </div>
              ) : null}
              {authorHeroStatistics?.latestAchievement ? (
                <div className={`flex min-h-0 w-full flex-col items-start justify-center overflow-hidden ${latestAcquaintance ? "border-t-2 border-stone-700/70 pt-4" : ""}`}>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-stone-600">
                    Новое достижение
                  </p>
                  <div className="mt-2 flex min-h-0 w-full min-w-0 flex-1 items-center gap-4">
                    <Link
                      href="/achievements"
                      aria-label="Открыть мои ачивки"
                      className="size-20 shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-900 focus-visible:ring-offset-2 lg:size-[5.5rem]"
                    >
                      {authorHeroStatistics.latestAchievement.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={authorHeroStatistics.latestAchievement.imageUrl}
                          alt=""
                          className="size-full object-contain drop-shadow-lg"
                        />
                      ) : (
                        <span className="grid size-full place-items-center rounded-full bg-amber-100/90 text-amber-900 shadow-lg">
                          <Trophy className="size-1/2" aria-hidden="true" />
                        </span>
                      )}
                    </Link>
                    <span className="media-carrier-font-pc-steam line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere] text-xl leading-tight" title={authorHeroStatistics.latestAchievement.name}>
                      {authorHeroStatistics.latestAchievement.name}
                    </span>
                  </div>
                </div>
              ) : null}
            </aside>
          ) : null}
        </div>

        <HomeAuthorStatisticsWithDemo
          mediaTypes={mediaTypes.filter((mediaType) => mediaType.isEnabled)}
          serverSummary={authorHeroStatistics?.ratingSummary ?? null}
        />

        <div className="grid gap-3 lg:grid-cols-3">
          <DailyRecommendation item={dailyDossier} mediaTypeName={dailyDossierMediaTypeName} />
          <ArchiveRiddle
            authenticated={Boolean(author)}
            isCompleted={activeQuizParticipant?.completed === true}
            participant={activeQuizParticipant}
            quiz={activeQuiz}
          />
          <LatestReview mediaTypeName={latestReviewMediaTypeName} review={latestReview} />
        </div>

        <EditorialCollectionsStrip collections={editorialCollections} />

        <ArchiveFeed items={archiveFeed} tiles={archiveFeedTiles} currentAuthor={author ? { id: author.id, name: author.name, code: author.code } : null} />

        <Suspense fallback={<RandomFranchiseSectionFallback />}>
          <RandomFranchiseSection promise={randomFranchisePromise} mediaTypes={mediaTypes} />
        </Suspense>
      </div>
    </main>
  );
}
