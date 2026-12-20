import { getNewYearQuoteTags } from "@/db/queries/seasonal-skins";
import { getRandomPublicQuote } from "@/db/queries/media-item-quotes";
import { resolveCoverUrl } from "@/lib/services/minio";

export async function POST(request: Request) {
  const seenIds: unknown = await request.json().catch(() => null);
  if (!Array.isArray(seenIds) || seenIds.length > 4096 ||
      !seenIds.every(id => Number.isInteger(id) && id > 0 && id <= 2147483647)) {
    return new Response(null, { status: 400 });
  }
  const excludeCode = new URL(request.url).searchParams.get("excludeCode") ?? undefined;
  const tags = await getNewYearQuoteTags();
  const quote = await getRandomPublicQuote({ tagIds: tags.map(tag => tag.id), seenIds, excludeCode });
  return Response.json(quote && { ...quote, cover: resolveCoverUrl(quote.cover) }, {
    headers: { "Cache-Control": "no-store" },
  });
}
