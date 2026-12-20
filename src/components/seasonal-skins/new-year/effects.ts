import type { QuizParticipantState } from "@/lib/quizzes/model";
import type { PostcardQuote } from "@/lib/media/quotes";
import { chooseEffect, type SnowflakeResult, type SnowflakeSettings } from "@/lib/seasonal-skins/snowflake";

export async function previewSnowflake(signal: AbortSignal, effects: SnowflakeSettings): Promise<SnowflakeResult> {
  const effect = chooseEffect(Math.random(), true, effects);
  if (effect !== "bonus") return { effect };

  // Preview only reads participation, even on the first catch.
  const response = await fetch("/api/quizzes/active/status", {
    method: "GET", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
  });
  if (!response.ok) return { effect: "fireworks" };
  const { participant }: { participant: QuizParticipantState | null } = await response.json();
  if (!participant || (participant.completed && participant.outcome !== "exhausted")) return { effect: "fireworks" };
  return { effect, quizId: participant.quizId, type: participant.type ?? "classic", revived: participant.outcome === "exhausted" };
}

export async function catchSnowflake(signal: AbortSignal): Promise<SnowflakeResult> {
  const response = await fetch("/api/seasonal-skin/new-year/catch", {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (!response.ok) return { effect: "fireworks" };
  return response.json();
}

const historyKey = "new-year:seen-quotes";
let history: number[] | undefined;

export function nextHistory(ids: number[], id: number) {
  return ids.includes(id) ? [id] : [...ids.slice(-4095), id];
}

export async function loadPostcard(signal: AbortSignal): Promise<PostcardQuote | null> {
  if (!history) {
    try {
      const ids = JSON.parse(sessionStorage.getItem(historyKey) ?? "[]");
      if (Array.isArray(ids) && ids.every(Number.isSafeInteger)) history = ids.slice(-4096);
    } catch { /* Storage may be disabled. */ }
    history ??= [];
  }
  const url = new URL("/api/seasonal-skin/new-year/quote", window.location.origin);
  const dossier = /^\/media\/([^/]+)\/?$/.exec(window.location.pathname);
  if (dossier) url.searchParams.set("excludeCode", decodeURIComponent(dossier[1]));
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(history),
    signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
  });
  if (!response.ok) return null;
  const quote: PostcardQuote | null = await response.json();
  if (quote && !signal.aborted) {
    history = nextHistory(history, quote.id);
    try { sessionStorage.setItem(historyKey, JSON.stringify(history)); } catch { /* Keep in memory. */ }
  }
  return quote;
}
