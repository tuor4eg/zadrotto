const RELEASE_TYPE_LABELS: Record<string, string> = {
  Album: "Альбом",
  Single: "Сингл",
  EP: "EP",
  Broadcast: "Радиозапись",
  Other: "Другое",
  Compilation: "Сборник",
  Soundtrack: "Саундтрек",
  Spokenword: "Разговорная запись",
  Interview: "Интервью",
  Audiobook: "Аудиокнига",
  "Audio drama": "Аудиоспектакль",
  Live: "Концертная запись",
  Remix: "Ремиксы",
  "DJ-mix": "DJ-микс",
  "Mixtape/Street": "Микстейп",
  Demo: "Демо",
  Fieldrecording: "Полевая запись",
};

export function getMusicReleaseTypeLabel(facts: Record<string, unknown>): string | null {
  const types = [facts.primaryType, ...(Array.isArray(facts.secondaryTypes) ? facts.secondaryTypes : [])];
  const labels = types.filter((type): type is string => typeof type === "string" && Boolean(type.trim()))
    .map(type => RELEASE_TYPE_LABELS[type.trim()] ?? type.trim());
  return labels.length ? [...new Set(labels)].join(" · ") : null;
}
