import { COLLECTION_LIMIT } from "@/lib/collection-import/background-model";

export type Choice = { included?: boolean; candidate?: string; defaultSelected?: boolean };

export function parseChoices(raw: string): Record<string, Choice> {
  if (raw.length > 1_000_000) return {};
  try {
    const data = JSON.parse(raw) as { expiresAt?: number; choices?: Record<string, Choice> } | null;
    if (typeof data?.expiresAt !== "number" || data.expiresAt <= Date.now() || !data.choices || typeof data.choices !== "object") return {};
    return Object.fromEntries(Object.entries(data.choices).flatMap(([position, choice]) => {
      if (!/^[1-9]\d{0,4}$/.test(position) || Number(position) > COLLECTION_LIMIT || !choice || typeof choice !== "object") return [];
      return [[position, {
        ...(typeof choice.included === "boolean" && { included: choice.included }),
        ...(typeof choice.defaultSelected === "boolean" && { defaultSelected: choice.defaultSelected }),
        ...(typeof choice.candidate === "string" && choice.candidate.length < 100 && { candidate: choice.candidate }),
      }]];
    }));
  } catch { return {}; }
}

export function selectedCount(defaultCount: number, choices: Record<string, Choice>, total: number) {
  const adjusted = Object.values(choices).reduce((count, choice) => {
    if (choice.included === undefined || choice.defaultSelected === undefined) return count;
    return count + Number(choice.included) - Number(choice.defaultSelected);
  }, defaultCount);
  return Math.min(total, Math.max(0, adjusted));
}

export function confirmationChoices(choices: Record<string, Choice>) {
  return Object.fromEntries(Object.entries(choices).map(([position, choice]) => [position, {
    ...(typeof choice.included === "boolean" && { included: choice.included }),
    ...(choice.candidate !== undefined && { candidate: choice.candidate }),
  }]));
}

export function formatEntryCount(count: number) {
  const plural = new Intl.PluralRules("ru-RU").select(count);
  const word = plural === "one" ? "запись" : plural === "few" ? "записи" : "записей";
  return `${new Intl.NumberFormat("ru-RU").format(count)} ${word}`;
}
