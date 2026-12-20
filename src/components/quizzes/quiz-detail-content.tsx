"use client";

import { ArrowLeft, CircleHelp } from "lucide-react";
import { useRef, useState, type TouchEvent } from "react";
import { useRouter } from "next/navigation";
import { CarouselArrowButton } from "@/components/archive/carousel-arrow-button";
import { ActiveQuizPanel } from "./active-quiz-panel";
import { QuizRules } from "./quiz-rules";
import type { ActiveQuiz, QuizParticipantState } from "@/lib/quizzes/model";

const SWIPE_DISTANCE = 56;

export function QuizDetailContent({ quiz, participant, finished, unavailableMediaTypeNames, adjacent }: {
  quiz: ActiveQuiz;
  participant: QuizParticipantState | null;
  finished: boolean;
  unavailableMediaTypeNames: string[];
  adjacent: { previousId: number | null; nextId: number | null };
}) {
  const [showRules, setShowRules] = useState(false);
  const router = useRouter();
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  function openQuiz(id: number | null) {
    if (id !== null) router.push(`/quizzes/${id}`);
  }
  function onTouchStart(event: TouchEvent) {
    if (event.touches.length !== 1) return;
    const target = event.target;
    if (target instanceof Element && target.closest("input, textarea, select, button, a, [data-quiz-scroll]")) {
      swipeStart.current = null;
      return;
    }
    const touch = event.touches[0];
    swipeStart.current = { x: touch.clientX, y: touch.clientY };
  }
  function onTouchEnd(event: TouchEvent) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || event.changedTouches.length !== 1) return;
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < SWIPE_DISTANCE || Math.abs(deltaX) < Math.abs(deltaY)) return;
    openQuiz(deltaX < 0 ? adjacent.nextId : adjacent.previousId);
  }
  return <div className="flex min-w-0 flex-col" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
    <div className="mb-5 grid shrink-0 grid-cols-[2.25rem_minmax(0,1fr)_2.25rem] items-center gap-2">
      <CarouselArrowButton direction="previous" size="default" className="disabled:invisible" aria-label="Предыдущий квиз" disabled={adjacent.previousId === null} onClick={() => openQuiz(adjacent.previousId)} />
      <div className="flex min-w-0 justify-center">
        <div className={quiz.audioUrl ? "relative max-w-full px-8" : "relative max-w-full"}>
          <h1 id="quiz-title" className="media-carrier-font-pc-steam text-center text-2xl sm:text-3xl">{showRules ? "Как играть" : quiz?.hintFormat === "audio" ? "Угадай мелодию" : "Квиз"}</h1>
          <button type="button" onClick={() => setShowRules(value => !value)}
            aria-label={showRules ? "Назад к квизу" : "Открыть правила квиза"}
            className={`absolute ${quiz.audioUrl ? "left-0" : "right-full mr-1"} top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-md text-stone-500 transition-colors hover:bg-stone-950/5 hover:text-stone-700`}>
            {showRules ? <ArrowLeft className="size-5" /> : <CircleHelp className="size-5" />}
          </button>
        </div>
      </div>
      <CarouselArrowButton direction="next" size="default" className="justify-self-end disabled:invisible" aria-label="Следующий квиз" disabled={adjacent.nextId === null} onClick={() => openQuiz(adjacent.nextId)} />
    </div>
    {showRules ? <QuizRules type={quiz?.type} budget={quiz?.attemptLimit} /> : <div className="relative min-w-0 flex-1">
      <ActiveQuizPanel finished={finished} participant={participant} quiz={quiz} unavailableMediaTypeNames={unavailableMediaTypeNames} />
    </div>}
  </div>;
}
