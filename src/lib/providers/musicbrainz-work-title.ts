import { normalizeSearchText } from "@/lib/search/normalize";

const partMarker = "(?:part|pt\\.?|act|часть|ч\\.?|акт|действие)";
const partNumber = "(?:[0-9]+(?:-(?:й|я|е))?|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|один|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|перв(?:ый|ая|ое)|втор(?:ой|ая|ое)|треть(?:ий|я|е)|четв[её]рт(?:ый|ая|ое)|пят(?:ый|ая|ое)|шест(?:ой|ая|ое)|седьм(?:ой|ая|ое)|восьм(?:ой|ая|ое)|девят(?:ый|ая|ое)|десят(?:ый|ая|ое))";
const partSuffix = new RegExp(
  `[\\s:.,;([—–-]+(?:${partMarker}[\\s.:-]*${partNumber}|${partNumber}\\s+${partMarker})(?:\\s*[\\])]|\\s*[.:,;—–-]\\s*.*|\\s*)$`,
  "iu",
);

export function getMusicBrainzWorkBaseTitle(title: string): string {
  const trimmed = title.trim();
  return trimmed.replace(partSuffix, "").trim() || trimmed;
}

export function normalizeMusicBrainzWorkTitle(title: string): string {
  return normalizeSearchText(
    getMusicBrainzWorkBaseTitle(title).normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " "),
  );
}
