import type { Metadata } from "next";
import Link from "next/link";

import { PublicSiteHeader } from "@/components/archive/public-site-header";
import { PaginationNav } from "@/components/pagination-nav";
import { QuizLeaderboard } from "@/components/quizzes/quiz-leaderboard";
import { getQuizLeaderboardPage } from "@/db/queries/quizzes";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";
import { requireAuthor } from "@/lib/auth/author-auth";
import { parsePage } from "@/lib/common/pagination";

export const metadata: Metadata = {
  title: "Таблица лидеров",
  description: "Все участники квизов архива.",
};

export const dynamic = "force-dynamic";

export default async function QuizLeaderboardPage({ searchParams }: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const author = await requireAuthor();
  const params = await searchParams;
  const [headerState, leaderboard] = await Promise.all([
    getPublicSiteHeaderState(author),
    getQuizLeaderboardPage(parsePage(Array.isArray(params.page) ? params.page[0] : params.page)),
  ]);

  return (
    <main className="archive-page flex min-h-screen px-3 pb-3 pt-3 text-stone-950 sm:px-5 sm:pb-5 lg:px-7 lg:pb-7">
      <div className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-3">
        <PublicSiteHeader {...headerState.headerProps} />
        <h1 className="sr-only">Таблица лидеров</h1>
        <QuizLeaderboard
          items={leaderboard.items}
          showAllLink={false}
          rankOffset={(leaderboard.page - 1) * leaderboard.pageSize}
          breadcrumbs={
            <nav aria-label="Хлебные крошки" className="media-carrier-font-pc-steam text-xs lowercase text-stone-600">
              <Link href="/quizzes" className="hover:text-red-950">Квизы</Link>
              <span aria-hidden="true"> / </span>
              <span aria-current="page">Таблица лидеров</span>
            </nav>
          }
          footer={
            <PaginationNav
              basePath="/quizzes/leaderboard"
              itemLabel="пользователей"
              page={leaderboard.page}
              pageSize={leaderboard.pageSize}
              searchParams={{}}
              showPageJump
              totalCount={leaderboard.totalCount}
              totalPages={leaderboard.totalPages}
              variant="archive"
            />
          }
        />
      </div>
    </main>
  );
}
