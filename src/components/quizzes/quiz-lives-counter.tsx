import { Heart } from "lucide-react";
import type { QuizParticipantState } from "@/lib/quizzes/model";

export function QuizLivesCounter({ participant }: { participant: QuizParticipantState }) {
  if (participant.type === "guess-all") return <GuessAllCounter bonusPoints={participant.bonusPoints} points={participant.points} total={participant.attemptLimit || null} />;
  return <div
    className={counterClass}
    role="status"
    aria-label={`Осталось ${participant.type === "mosaic" ? "очков" : "попыток"}: ${participant.attemptsRemaining} из ${participant.attemptLimit}`}
  >
    <Heart aria-hidden="true" className="size-5 shrink-0 fill-red-700 text-red-800 drop-shadow-sm" />
    <span aria-hidden="true" className="whitespace-nowrap font-medium tabular-nums text-red-900">× {participant.attemptsRemaining}</span>
  </div>;
}

const counterClass = "archive-paper-surface pointer-events-auto flex items-center gap-1 rounded-full border border-red-900/25 bg-stone-50/90 px-3 py-2 shadow-[0_10px_24px_rgba(28,25,23,0.2)] backdrop-blur-sm";

export function GuessAllCounter({ points, total, bonusPoints = 0 }: { bonusPoints?: number; points: number; total: number | null }) {
  const count = total === null ? points : `${points} из ${total}`;
  return <div className={counterClass} role="status" aria-label={`Набрано очков: ${count}${bonusPoints ? ", бонус плюс один" : ""}`}>
    <Heart aria-hidden="true" className="size-5 shrink-0 fill-red-700 text-red-800 drop-shadow-sm" />
    <span aria-hidden="true" className="whitespace-nowrap font-medium tabular-nums text-red-900">× {count}</span>
    {bonusPoints > 0 && <span aria-hidden="true" className="rounded-full bg-amber-200 px-1.5 text-sm font-bold text-amber-950">+1</span>}
  </div>;
}
