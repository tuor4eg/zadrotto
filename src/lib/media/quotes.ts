export const QUOTE_TEXT_LIMIT = 200;
export const QUOTE_ATTRIBUTION_LIMIT = 50;

export type QuoteInput = { text: string; attribution: string | null };
export type MediaItemQuote = QuoteInput & { id: number };

export function parseQuote(data: FormData): QuoteInput | null {
  const rawText = data.get("text");
  const rawAttribution = data.get("attribution") ?? "";
  if (typeof rawText !== "string" || typeof rawAttribution !== "string") return null;
  const text = rawText.replace(/\r\n?/g, "\n").trim();
  const attribution = rawAttribution.trim() || null;
  if (!text || text.length > QUOTE_TEXT_LIMIT || (attribution && attribution.length > QUOTE_ATTRIBUTION_LIMIT)) return null;
  return { text, attribution };
}

export type PostcardQuote = MediaItemQuote & {
  code: string;
  title: string;
  releaseYear: number | null;
  cover: string | null;
};
