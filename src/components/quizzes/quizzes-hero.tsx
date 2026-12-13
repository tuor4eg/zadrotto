import { ArchivePageHeading } from "@/components/archive/archive-page-heading";
import Image from "next/image";

import { QuizHeroStatistics } from "@/components/quizzes/quiz-hero-statistics";
import type { AuthorQuizStatistics } from "@/lib/quizzes/model";

export function QuizzesHero({ statistics }: { statistics: AuthorQuizStatistics }) {
  return (
    <section
      className="archive-paper archive-panel media-carrier-font-pc-steam relative flex items-start overflow-hidden p-4 pb-3 sm:min-h-[320px] sm:p-6 sm:pb-4 lg:h-[360px]" data-seasonal-surface="quizzes-hero"
      aria-labelledby="quizzes-title"
    >
      <Image
        src="/back_quizzes.webp"
        alt=""
        fill
        priority
        sizes="(max-width: 1023px) 100vw, 67vw"
        className="z-0 object-cover object-right lg:hidden"
        style={{ opacity: 0.25 }}
      />
      <div
        aria-hidden="true"
        className="hidden lg:block"
        style={{
          aspectRatio: "1600 / 900",
          backgroundImage: "url('/back_quizzes.webp')",
          backgroundPosition: "right center",
          backgroundRepeat: "no-repeat",
          backgroundSize: "auto 100%",
          height: "100%",
          maskImage: "linear-gradient(to right, transparent 0%, rgba(0,0,0,.05) 18%, rgba(0,0,0,.22) 38%, rgba(0,0,0,.55) 56%, rgba(0,0,0,.84) 72%, #000 86%, #000 100%)",
          position: "absolute",
          right: 0,
          top: 0,
          WebkitMaskImage: "linear-gradient(to right, transparent 0%, rgba(0,0,0,.05) 18%, rgba(0,0,0,.22) 38%, rgba(0,0,0,.55) 56%, rgba(0,0,0,.84) 72%, #000 86%, #000 100%)",
          zIndex: 0,
        }}
      />

      <div className="relative z-20 flex h-full w-full flex-col lg:max-w-[58%]">
        <ArchivePageHeading id="quizzes-title" title="Квизы" description="Проверь свои знания или узнай что-то новое. Здесь тебя ждут интересные вопросы и хорошая компания" />
        <QuizHeroStatistics
          currentCorrectStreak={statistics.currentCorrectStreak}
          playedCount={statistics.playedCount}
          totalPoints={statistics.totalPoints}
        />
      </div>
    </section>
  );
}
