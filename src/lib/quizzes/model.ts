import type { MediaType } from "@/lib/media/types";
import type { MosaicState } from "./mosaic";
import { QUIZ_MECHANICS, type QuizType } from "./mechanics";

export type { QuizType } from "./mechanics";

export type QuizState = "scheduled" | "active" | "finished" | "disabled";
export type ActiveQuiz = {
  id: number;
  question: string | null;
  hintFormat?: "image" | "audio";
  audioUrl?: string | null;
  imageUrl: string | null;
  mediaTypes: MediaType[];
  mediaTypeOptions?: { code: MediaType; name: string }[];
  startsAt: string;
  endsAt: string;
  attemptLimit: number;
} & ({ type: "guess-all"; config: {showTotal: boolean}; configVersion: number } | { type?: "classic"; config?: null; configVersion?: number } | { type: "mosaic"; config: { seed: number } | null; configVersion: number });
export type ActiveQuizContext = Pick<ActiveQuiz, "id" | "mediaTypes">;
export type QuizParticipantOutcome = "correct" | "exhausted" | "partial";
export type QuizParticipantState = {
  bonusPoints: number;
  quizId: number;
  attemptLimit: number;
  attemptsRemaining: number;
  completed: boolean;
  outcome: QuizParticipantOutcome | null;
  points: number;
  type?: QuizType;
  revision?: number;
  lockedUntil?: string | null;
  mosaic?: MosaicState | null;
  awardedPoints?: number | null;
};

export type AuthorQuizStatistics = {
  playedCount: number;
  correctCount: number;
  accuracyPercent: number;
  firstTryCorrectCount: number;
  currentCorrectStreak: number;
  bestCorrectStreak: number;
  totalPoints: number;
  totalTimeSeconds: number;
};

export function formatQuizTimeRemaining(endsAt: string | Date, now = new Date()) {
  const totalSeconds = Math.ceil(Math.max(
    0,
    new Date(endsAt).getTime() - now.getTime(),
  ) / 1_000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `Осталось ${days} д ${hours} ч`;
  if (hours > 0) return `Осталось ${hours} ч ${minutes} м`;
  if (minutes > 0) return `Осталось ${minutes} м ${seconds} с`;
  return `Осталось ${seconds} с`;
}

export function formatQuizDuration(totalSeconds: number | null) {
  if (totalSeconds === null || !Number.isFinite(totalSeconds)) return "—";

  const roundedSeconds = Math.max(0, Math.round(totalSeconds));
  const days = Math.floor(roundedSeconds / 86_400);
  const hours = Math.floor((roundedSeconds % 86_400) / 3_600);
  const minutes = Math.floor((roundedSeconds % 3_600) / 60);
  const seconds = roundedSeconds % 60;
  const parts = [
    days > 0 ? `${days} д` : null,
    hours > 0 || days > 0 ? `${hours} ч` : null,
    minutes > 0 || hours > 0 || days > 0 ? `${minutes} м` : null,
    `${seconds} с`,
  ];

  return parts.filter(Boolean).join(" ");
}

export function calculateQuizPoints(input: {
  outcome: QuizParticipantOutcome | null;
  attemptsRemaining: number;
  awardedPoints?: number | null;
}) {
  return input.awardedPoints ?? (input.outcome === "correct" ? input.attemptsRemaining : 0);
}

export function hasAnsweredQuiz(input: {
  type?: QuizType;
  outcome: QuizParticipantOutcome | null;
  attemptLimit: number;
  attemptsRemaining: number;
  wrongAnswers?: number;
}) {
  if (input.outcome === "correct") return true;
  return input.type === "mosaic" || input.type === "guess-all"
    ? (input.wrongAnswers ?? 0) > 0
    : input.attemptsRemaining < input.attemptLimit;
}

export function calculateAuthorQuizStatistics(rows: readonly {
  outcome: QuizParticipantOutcome;
  attemptsRemaining: number;
  attemptLimit: number;
  durationSeconds: number;
  type?: QuizType;
  wrongAnswers?: number;
  awardedPoints?: number | null;
}[]): AuthorQuizStatistics {
  let correctCount = 0;
  let firstTryCorrectCount = 0;
  let currentCorrectStreak = 0;
  let bestCorrectStreak = 0;
  let totalPoints = 0;
  let totalTimeSeconds = 0;

  for (const row of rows) {
    totalTimeSeconds += Math.max(0, row.durationSeconds);
    if (row.outcome === "correct") {
      correctCount += 1;
      currentCorrectStreak += 1;
      bestCorrectStreak = Math.max(bestCorrectStreak, currentCorrectStreak);
      if (QUIZ_MECHANICS[row.type ?? "classic"].isFirstAnswer(row)) firstTryCorrectCount += 1;
      totalPoints += calculateQuizPoints(row);
    } else if (row.outcome === "partial") {
      totalPoints += row.awardedPoints ?? 0;
    } else {
      currentCorrectStreak = 0;
    }
  }

  return {
    playedCount: rows.length,
    correctCount,
    accuracyPercent: rows.length === 0 ? 0 : Math.round((correctCount / rows.length) * 100),
    firstTryCorrectCount,
    currentCorrectStreak,
    bestCorrectStreak,
    totalPoints,
    totalTimeSeconds,
  };
}

export function isQuizMediaTypeAllowed(
  quizMediaTypes: readonly MediaType[],
  mediaType: MediaType,
) {
  return quizMediaTypes.length === 0 || quizMediaTypes.includes(mediaType);
}

export function getQuizState(input: { enabled: boolean; startsAt: Date; endsAt: Date }, now = new Date()): QuizState {
  if (!input.enabled) return "disabled";
  if (input.startsAt > now) return "scheduled";
  if (input.endsAt <= now) return "finished";
  return "active";
}
