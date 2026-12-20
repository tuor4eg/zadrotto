"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { EditorialCollectionGroupItem } from "@/db/queries/editorial-collections";
import { ARCHIVE_ONBOARDING_RATING_SAVED_EVENT, USER_HUD_REFRESH_EVENT } from "@/lib/onboarding/model";
import { Button } from "@/components/ui/button";
import { GuessAllSlot } from "./guess-all-slot";
import { QuizEntryTile } from "./quiz-selected-entry";

type AnswerPage = {
  items: {
    found: boolean;
    entry: EditorialCollectionGroupItem | null;
    series: { title: string; href: string } | null;
  }[];
  hasMore: boolean;
  ratingAuthor: { name: string; code: string };
  revealed: boolean;
  comment: string | null;
};

const PAGE_SIZE = 20;

export function GuessAllAnswers({ quizId, points, total, reveal }: {
  quizId: number;
  points: number;
  total: number;
  reveal: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const lastPoints = useRef(points);
  const [slotLimit, setSlotLimit] = useState(PAGE_SIZE);
  const [offset, setOffset] = useState(0);
  const [pages, setPages] = useState<AnswerPage[]>([]);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  // Only the last, incomplete page changes when the player finds another answer.
  const visibleCount = Math.min(points, offset + PAGE_SIZE);
  useEffect(() => {
    if (!reveal && !visibleCount) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/quizzes/${quizId}/answers?offset=${offset}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("answers-unavailable");
        const page = await response.json() as AnswerPage;
        if (controller.signal.aborted) return;
        setPages(previous => [...previous.slice(0, offset / PAGE_SIZE), page]);
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [quizId, visibleCount, reveal, offset, retry]);

  useEffect(() => {
    function refresh() {
      setOffset(0);
      setRetry(value => value + 1);
    }
    window.addEventListener(ARCHIVE_ONBOARDING_RATING_SAVED_EVENT, refresh);
    window.addEventListener(USER_HUD_REFRESH_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(ARCHIVE_ONBOARDING_RATING_SAVED_EVENT, refresh);
      window.removeEventListener(USER_HUD_REFRESH_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const page = pages[offset / PAGE_SIZE];
  const items = pages.flatMap(part => part.items);
  const more = page?.hasMore || points > offset + PAGE_SIZE;
  const empty = reveal || more ? 0 : Math.max(0, total - items.length);
  const slots = Math.min(empty, slotLimit);
  useEffect(() => {
    if (reveal || points <= lastPoints.current || !page || error) return;
    if (points > offset + PAGE_SIZE) {
      const frame = requestAnimationFrame(() => setOffset(offset + PAGE_SIZE));
      return () => cancelAnimationFrame(frame);
    }
    if (items.length < points) return;
    lastPoints.current = points;
    row.current?.children[points - 1]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [points, page, offset, items.length, reveal, error]);
  if (!points && !total && !reveal) return null;
  return <section aria-label="Ответы на вопрос" className="grid w-full min-w-0 gap-2">
    {pages[0]?.revealed && pages[0].comment ? <p className="whitespace-pre-wrap break-words text-sm text-stone-700">{pages[0].comment}</p> : null}
    <div ref={row} data-quiz-scroll onScroll={({ currentTarget }) => {
      if (currentTarget.scrollWidth - currentTarget.scrollLeft - currentTarget.clientWidth > 200) return;
      if (page && more && !error) setOffset(offset + PAGE_SIZE);
      else if (slots < empty) setSlotLimit(slots + PAGE_SIZE);
    }} className="flex min-w-0 items-start justify-start gap-4 overflow-x-auto overscroll-x-contain px-1 py-3">
      {items.map(({ entry, series, found }, index) => <div key={index} className="grid w-32 shrink-0 gap-2 sm:w-36">
        {reveal ? <p className="text-sm font-medium text-stone-700">{found ? "Угадано" : "Пропущено"}</p> : null}
        {series ? <Link href={series.href} className="grid aspect-[2/3] place-content-center break-words rounded-md border border-stone-400/50 bg-stone-900/5 p-2 text-sm hover:underline">
          Серия «{series.title}»
        </Link> : entry ? <QuizEntryTile horizontalScroll preview={{ entry, ratingAuthor: pages[0].ratingAuthor }} />
          : <p className="text-sm text-stone-500">Запись недоступна</p>}
      </div>)}
      {error ? <Button variant="outline" type="button" className="self-center" onClick={() => setRetry(value => value + 1)}>Повторить загрузку</Button>
        : !page && (points > 0 || reveal) ? <p role="status" className="self-center text-sm text-stone-500">Загружаем ответы…</p>
        : more ? <Button variant="outline" type="button" className="self-center" onClick={() => setOffset(offset + PAGE_SIZE)}>Ещё ответы</Button> : null}
      {Array.from({ length: slots }, (_, index) => <GuessAllSlot key={index} />)}
    </div>
  </section>;
}
