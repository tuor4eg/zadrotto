import { Archive, AudioLines, CircleHelp, Trophy, Users } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { QuizEmptyState } from "@/components/quizzes/quiz-empty-state";
import { QuizFittingRows } from "@/components/quizzes/quiz-fitting-rows";
import type { getQuizArchive } from "@/db/queries/quizzes";

type QuizArchiveItem = Awaited<ReturnType<typeof getQuizArchive>>[number];

const slidingPuzzleTiles = [
  1, 2, 3, 4,
  5, 0, 6, 8,
  9, 10, 7, 11,
  13, 14, 15, 12,
];

const mosaicThumbnail = (
  <span aria-hidden="true" className="grid h-14 w-20 shrink-0 grid-cols-4 grid-rows-4 gap-px rounded-md border border-stone-400/50 bg-stone-700/75 p-0.5">
    {slidingPuzzleTiles.map((tile) => (
      <span
        key={tile}
        className={tile === 0
          ? "rounded-sm bg-stone-800/60 shadow-inner"
          : "grid place-items-center rounded-sm bg-amber-100 text-[8px] font-semibold leading-none tabular-nums text-stone-800 shadow-sm"}
      >
        {tile || null}
      </span>
    ))}
  </span>
);

export function QuizArchiveList({ items, showAllLink = true, breadcrumbs, fitRows = false, footer }: { items: QuizArchiveItem[]; showAllLink?: boolean; breadcrumbs?: ReactNode; fitRows?: boolean; footer?: ReactNode }) {
  const body = (
    <>
      {breadcrumbs ? <div className="mb-5">{breadcrumbs}</div> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-400/25 pb-3">
        <h2
          id="quiz-archive-title"
          className="flex items-center gap-2 media-carrier-font-pc-steam text-xl leading-none sm:text-2xl"
        >
          <Archive className="size-5 shrink-0 text-red-950/70" aria-hidden="true" />
          Архив квизов
        </h2>
        {showAllLink ? (
          <Link href="/quizzes/archive" className="shrink-0 text-[10px] uppercase tracking-wider text-stone-600 hover:text-red-950">
            Смотреть всё →
          </Link>
        ) : null}
      </div>

      {items.length > 0 ? (
        <QuizFittingRows enabled={fitRows}>
          <ul className="mt-3 divide-y divide-dashed divide-stone-400/35">
            {items.map((item) => (
              <li key={item.id} data-quiz-row className="py-2 first:pt-0">
                <Link
                  href={`/quizzes/${item.id}`}
                  className="flex min-w-0 gap-3 rounded-md transition-colors hover:bg-stone-400/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-stone-700"
                >
                  {item.type === "mosaic" ? mosaicThumbnail : item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.imageUrl}
                      alt=""
                      className="h-14 w-20 shrink-0 rounded-md border border-stone-400/30 object-cover"
                    />
                  ) : (
                    <span className="grid h-14 w-20 shrink-0 place-items-center rounded-md border border-stone-400/30 bg-stone-300/35">
                      {item.audioUrl ? <AudioLines aria-hidden="true" className="size-8 text-red-950/70" /> : item.question?.trim() ? (
                        <CircleHelp className="size-9 text-stone-500" aria-hidden="true" />
                      ) : (
                        <Archive className="size-5 text-stone-500" aria-hidden="true" />
                      )}
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm leading-snug text-stone-950 sm:text-base">
                      {item.audioUrl ? ["Угадай мелодию", item.question?.trim()].filter(Boolean).join(" · ") : item.question?.trim() || "Квиз без текстового вопроса"}
                    </p>
                    {item.mediaTypes.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {item.mediaTypes.map((mediaType) => (
                          <span
                            key={mediaType.code}
                            className="rounded-sm bg-stone-300/60 px-1.5 py-0.5 text-[8px] uppercase tracking-wide text-stone-600"
                          >
                            {mediaType.name}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <dl className="shrink-0 space-y-1 text-[10px] leading-tight text-stone-600">
                    <div className="flex items-center gap-1.5">
                      <Users className="size-3.5 shrink-0" aria-hidden="true" />
                      <dt className="sr-only">Участников</dt>
                      <dd>{item.participantCount.toLocaleString("ru-RU")}</dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Trophy className="size-3.5 shrink-0" aria-hidden="true" />
                      <dt className="sr-only">Ответили правильно</dt>
                      <dd className="truncate">{item.correctCount}</dd>
                    </div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        </QuizFittingRows>
      ) : (
        <QuizEmptyState
          imageSrc="/quiz_archieve_placeholder.webp"
          title="Здесь пока нет завершенных квизов"
          description="Самое время стать частью истории"
        />
      )}
    </>
  );

  return (
    <section
      className={`archive-paper archive-panel media-carrier-font-pc-steam [&_*]:[font-family:inherit] h-full min-h-80 ${footer ? "flex flex-1 flex-col overflow-hidden" : `p-4 sm:p-5 ${fitRows ? "flex flex-col lg:min-h-0" : ""}`}`}
      data-seasonal-surface="quiz-archive"
      aria-labelledby="quiz-archive-title"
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
