import { type Preview, type PublicCandidate, COLLECTION_LIMIT } from "./background-model";

export type ImportConfirmation = {
  choices: Record<string, { included?: boolean; candidate?: string }>;
  transferRatings: boolean;
  overwriteRatings: boolean;
};
export const candidateKey = (candidate: PublicCandidate) =>
  `${candidate.mediaType}:${candidate.externalId}:${candidate.mediaItemId ?? ""}`;

export function parseImportConfirmation(body: Record<string, unknown> | null): ImportConfirmation | null {
  if (!body || (body.transferRatings !== undefined && typeof body.transferRatings !== "boolean")
    || (body.overwriteRatings !== undefined && typeof body.overwriteRatings !== "boolean")) return null;
  const choices = body.choices ?? {};
  if (!choices || typeof choices !== "object" || Array.isArray(choices) || Object.keys(choices).length > COLLECTION_LIMIT) return null;
  for (const [position, value] of Object.entries(choices)) {
    if (!/^[1-9]\d{0,4}$/.test(position) || Number(position) > COLLECTION_LIMIT
      || !value || typeof value !== "object" || Array.isArray(value)) return null;
    const choice = value as Record<string, unknown>;
    if (Object.keys(choice).some(key => key !== "included" && key !== "candidate")
      || (choice.included !== undefined && typeof choice.included !== "boolean")
      || (choice.candidate !== undefined && (typeof choice.candidate !== "string" || choice.candidate.length > 200))) return null;
  }
  return { choices: choices as ImportConfirmation["choices"], transferRatings: body.transferRatings ?? true, overwriteRatings: body.overwriteRatings ?? false };
}

export function selectImportCandidates(rows: { position: number; preview: Preview | null }[], input: ImportConfirmation) {
  const positions = new Set(rows.map(row => String(row.position)));
  if (Object.keys(input.choices).some(position => !positions.has(position))) return null;
  const selected: { position: number; candidate: PublicCandidate | null }[] = [];
  for (const row of rows) {
    if (!row.preview) return null;
    const choice = input.choices[String(row.position)];
    const candidate = choice?.candidate === undefined
      ? row.preview.candidates.length === 1 ? row.preview.candidates[0] : undefined
      : row.preview.candidates.find(candidate => candidateKey(candidate) === choice.candidate);
    if (choice?.candidate !== undefined && !candidate) return null;
    const included = choice?.included ?? row.preview.preselected;
    if (included && !candidate) return null;
    selected.push({ position: row.position, candidate: included ? candidate! : null });
  }
  return selected;
}
