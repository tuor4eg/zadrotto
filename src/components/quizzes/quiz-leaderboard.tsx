import { Trophy } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { QuizEmptyState } from "@/components/quizzes/quiz-empty-state";
import { QuizFittingRows } from "@/components/quizzes/quiz-fitting-rows";
import { Avatar } from "@/components/ui/avatar";
import type { getQuizLeaderboard } from "@/db/queries/quizzes";
import { formatQuizDuration } from "@/lib/quizzes/model";

type QuizLeaderboardItem = Awaited<ReturnType<typeof getQuizLeaderboard>>[number];

export function QuizLeaderboard({
  items,
  fitRows = false,
  showAllLink = true,
  breadcrumbs,
  footer,
  rankOffset = 0,
}: {
  items: QuizLeaderboardItem[];
  fitRows?: boolean;
  showAllLink?: boolean;
  breadcrumbs?: ReactNode;
  footer?: ReactNode;
  rankOffset?: number;
}) {
  const body = (
    <>
      {breadcrumbs ? <div className="mb-5">{breadcrumbs}</div> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-400/25 pb-3">
        <h2
          id="quiz-leaderboard-title"
          className="flex items-center gap-2 media-carrier-font-pc-steam text-xl leading-none sm:text-2xl"
        >
          <Trophy className="size-5 shrink-0 text-red-950/70" aria-hidden="true" />
          Таблица лидеров
        </h2>
        {showAllLink && items.length > 0 ? (
          <Link href="/quizzes/leaderboard" className="shrink-0 text-[10px] uppercase tracking-wider text-stone-600 hover:text-red-950">
            Смотреть всё →
          </Link>
        ) : null}
      </div>

      {items.length > 0 ? (
        <QuizFittingRows enabled={fitRows}>
          <table className="mt-3 w-full table-auto border-collapse text-left">
            <thead>
              <tr className="text-[8px] uppercase tracking-[0.1em] text-stone-500 sm:text-[9px]">
                <th className="w-px whitespace-nowrap pb-2 pr-3 font-normal">#</th>
                <th className="w-full pb-2 font-normal">Пользователь</th>
                <th className="w-px whitespace-nowrap px-2 pb-2 text-center font-normal">Очки</th>
                <th className="w-px whitespace-nowrap pb-2 pl-3 text-right font-normal">Время</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dashed divide-stone-400/35">
              {items.map((item, index) => (
                <tr key={item.authorId} data-quiz-row className="[&>td]:transition-colors hover:[&>td]:bg-stone-400/10">
                  <td className="whitespace-nowrap py-2 pr-3 text-xs tabular-nums text-stone-600">
                    {rankOffset + index + 1}
                  </td>
                  <td className="min-w-0 py-2 pr-2">
                    <Link
                      href={`/users/${item.authorId}`}
                      className="flex min-w-0 items-center gap-2 hover:text-red-950"
                    >
                      <Avatar
                        name={item.authorName}
                        objectKey={item.authorAvatarObjectKey}
                        className="size-8 text-[10px]"
                      />
                      <span className="w-0 min-w-0 flex-1 truncate text-sm sm:text-base">{item.authorName}</span>
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-center text-lg font-semibold tabular-nums text-stone-950">
                    {item.totalPoints}
                  </td>
                  <td className="whitespace-nowrap py-2 pl-3 text-right text-[10px] tabular-nums text-stone-600 sm:text-xs">
                    {formatQuizDuration(item.totalTimeSeconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </QuizFittingRows>
      ) : (
        <QuizEmptyState
          imageSrc="/quiz_win_placeholder.webp"
          title="Пьедестал пока пустует"
          description={
            <>
              Стань одним из первых, кто пройдёт квиз,<br />
              и попади в таблицу лучших!<br />
              Всё только начинается
            </>
          }
        />
      )}
    </>
  );

  return (
    <section
      className={`archive-paper archive-panel media-carrier-font-pc-steam [&_*]:[font-family:inherit] h-full min-h-80 ${footer ? "flex flex-1 flex-col overflow-hidden" : `p-4 sm:p-5 ${fitRows ? "flex flex-col lg:min-h-0" : ""}`}`}
      data-seasonal-surface="quiz-leaderboard"
      aria-labelledby="quiz-leaderboard-title"
    >
      {footer ? <div className="p-4 sm:p-5">{body}</div> : body}
      {footer ? (
        <div className="mt-auto border-t border-stone-400/45 bg-amber-50/20 px-3 py-3 [&>nav]:border-0 [&>nav]:bg-transparent [&>nav]:p-0 [&>nav]:shadow-none sm:px-4">
          {footer}
        </div>
      ) : null}
    </section>
  );
}
