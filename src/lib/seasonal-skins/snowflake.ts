import type { QuizType } from "@/lib/quizzes/model";

export type SnowflakeResult =
  | { effect: "fireworks" | "postcard" }
  | { effect: "bonus"; quizId: number; type: QuizType; revived: boolean };

export const DEFAULT_EFFECTS = { fireworks: 60, postcard: 35, bonus: 5, interval: 1.5 };
export type SnowflakeSettings = typeof DEFAULT_EFFECTS;

export function parseEffects(form: FormData): SnowflakeSettings | null {
  function number(key: string) {
    const value = form.get(key);
    return typeof value === "string" && value.trim() ? Number(value) : NaN;
  }
  const fireworks = number("fireworks");
  const postcard = number("postcard");
  const bonus = number("bonus");
  const interval = number("interval");
  if (![fireworks, postcard, bonus].every(n => Number.isInteger(n) && n >= 0 && n <= 100) ||
      fireworks + postcard + bonus !== 100 || !Number.isInteger(interval * 10) || interval < 1 || interval > 10) return null;
  return { fireworks, postcard, bonus, interval };
}

export function chooseEffect(random: number, eligible: false, settings?: SnowflakeSettings): "postcard" | "fireworks";
export function chooseEffect(random: number, eligible: boolean, settings?: SnowflakeSettings): SnowflakeResult["effect"];
export function chooseEffect(random: number, eligible: boolean, settings = DEFAULT_EFFECTS): SnowflakeResult["effect"] {
  const { fireworks, postcard } = settings;
  if (random < fireworks / 100) return "fireworks";
  if (random < (fireworks + postcard) / 100) return "postcard";
  return eligible ? "bonus" : "fireworks";
}
