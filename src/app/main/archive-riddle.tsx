"use client";

import { CircleHelp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { AuthorLoginModal } from "@/app/author/login/author-login-modal";
import { QuizAudioPlayer } from "@/components/quizzes/quiz-audio-player";
import { QuizNoActiveState } from "@/components/quizzes/quiz-no-active-state";
import { MosaicCanvas } from "@/components/quizzes/mosaic-canvas";
import { useExternalInterface } from "@/components/external-interface/external-interface-layer";
import { formatQuizTimeRemaining, type ActiveQuiz, type QuizParticipantState } from "@/lib/quizzes/model";

type ArchiveRiddleProps = {
  authenticated: boolean;
  isCompleted: boolean;
  participant?: QuizParticipantState | null;
  quiz: ActiveQuiz | null;
  size?: "default" | "large";
};

export function ArchiveRiddle({
  authenticated,
  isCompleted,
  participant,
  quiz,
  size = "default",
}: ArchiveRiddleProps) {
  const router = useRouter();
  const { quizParticipant } = useExternalInterface();
  const currentParticipant = quizParticipant?.quizId === quiz?.id ? quizParticipant : participant;
  const completed = currentParticipant?.completed ?? isCompleted;
  const [loginOpen, setLoginOpen] = useState(false);
  const [now, setNow] = useState<Date | null>(null);

  function openQuiz(event?: React.MouseEvent<HTMLElement>) {
    if (!quiz) return;
    if (event?.target instanceof Element && event.target.closest("[data-quiz-player]")) return;
    if (!authenticated) {
      setLoginOpen(true);
      return;
    }
    router.push(`/quizzes/${quiz.id}`);
  }

  function handleCardKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;

    event.preventDefault();
    openQuiz();
  }

  useEffect(() => {
    if (!quiz) return;

    const initialTimeout = window.setTimeout(() => setNow(new Date()), 0);
    const interval = window.setInterval(() => setNow(new Date()), 1_000);

    return () => {
      window.clearTimeout(initialTimeout);
      window.clearInterval(interval);
    };
  }, [quiz]);

  const timeRemaining = quiz && now ? formatQuizTimeRemaining(quiz.endsAt, now) : null;
  const imageMaxHeightClassName = size === "large"
    ? "max-h-[250px]"
    : "max-h-[170px]";

  return (
    <>
      <section
      className={`archive-paper archive-panel relative flex min-h-[280px] cursor-pointer flex-col overflow-hidden p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-stone-950 sm:p-4 lg:min-h-0 ${size === "large" ? "lg:h-[360px]" : "lg:h-[280px]"}`}
      data-seasonal-surface="quiz" aria-labelledby="main-archive-riddle"
      onClick={openQuiz}
      onKeyDown={quiz?.audioUrl ? undefined : handleCardKeyDown}
      role={quiz && !quiz.audioUrl ? "link" : undefined}
      tabIndex={quiz && !quiz.audioUrl ? 0 : undefined}
    >
      <div className="flex flex-wrap shrink-0 items-baseline gap-x-2 gap-y-1 md:h-8 sm:flex-nowrap">
          <CircleHelp aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-red-950/70" />
          <h2 id="main-archive-riddle" className="media-carrier-font-pc-steam text-2xl leading-none text-stone-950">
            {quiz?.audioUrl ? (
              <button type="button" className="cursor-pointer text-left hover:text-red-950 focus-visible:outline-2">
                Угадай мелодию
              </button>
            ) : "Загадка архива"}
          </h2>
          {timeRemaining ? (
            <span className="archive-riddle-timer ml-auto shrink-0 whitespace-nowrap text-right text-xs text-stone-600">
              {timeRemaining}
            </span>
          ) : null}
      </div>

      {quiz ? (
          <>
            <p className={`media-carrier-font-pc-steam mt-1 shrink-0 text-center whitespace-pre-wrap text-xl leading-7 text-stone-900 ${quiz.audioUrl ? "line-clamp-2" : ""}`}>
              {quiz.question?.trim() || (quiz.audioUrl ? "Послушайте фрагмент и найдите запись в архиве." : quiz.type === "mosaic" ? "Угадай по мозаике" : quiz.type === "guess-all" ? "Угадай все" : "Ответ спрятан среди записей архива.")}
            </p>
            {quiz.audioUrl ? (
              <div data-quiz-player className="mx-auto my-auto w-full max-w-xl cursor-default">
                <QuizAudioPlayer src={quiz.audioUrl} />
              </div>
            ) : <div className="relative mt-4 flex min-h-0 flex-1 items-center justify-center py-2">
              {quiz.type === "mosaic" && !completed ? (
                <div className={`pointer-events-none max-w-[90%] ${size === "large" ? "w-[150px]" : "w-[96px]"}`}>
                  <MosaicCanvas key={quiz.id} readOnly imageUrl={quiz.imageUrl} seed={quiz.config?.seed ?? 0} openedMask={currentParticipant?.mosaic?.openedMask ?? 0} />
                </div>
              ) : quiz.imageUrl ? (
                <div
                  className={`flex max-w-[90%] items-center justify-center ${imageMaxHeightClassName}`}
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={quiz.imageUrl}
                      alt="Кадр из загадки"
                      className={`max-w-full rounded-md object-contain ${imageMaxHeightClassName}`}
                    />
                </div>
              ) : null}
            </div>}
          </>
        ) : (
          <QuizNoActiveState compact={size === "default"} />
      )}
      </section>
      {loginOpen
        ? createPortal(
            <AuthorLoginModal
              onClose={() => setLoginOpen(false)}
              onSuccess={() => {
                setLoginOpen(false);
                router.refresh();
                if (quiz) router.push(`/quizzes/${quiz.id}`);
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}
