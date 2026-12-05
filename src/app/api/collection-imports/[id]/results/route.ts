import { getCollectionImportResults } from "@/db/queries/collection-imports";
import { RESULT_CATEGORIES, type ResultCategory } from "@/lib/collection-import/background-model";
import { authorRequest, json, pagination, validImportId } from "@/lib/collection-import/http-api";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return authorRequest(request, async (authorId) => {
    const { id } = await params;
    if (!validImportId(id)) return json({ error: "not_found" }, 404);
    const page = pagination(request);
    if (!page || (page.category !== null && !RESULT_CATEGORIES.some((value) => value === page.category))) {
      return json({ error: "invalid-filter" }, 400);
    }
    const result = await getCollectionImportResults(authorId, id, page.offset, (page.category ?? undefined) as ResultCategory | undefined);
    if (result.kind !== "ok") return json({ error: result.kind }, result.kind === "not_found" ? 404 : 409);
    return json({ page: page.page, results: result.results, hasMore: result.hasMore });
  });
}
