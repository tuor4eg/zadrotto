import { getCollectionImport } from "@/db/queries/collection-imports";
import { authorRequest, json, validImportId } from "@/lib/collection-import/http-api";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return authorRequest(request, async (authorId) => {
    const { id } = await params;
    const result = validImportId(id) ? await getCollectionImport(authorId, id) : null;
    return result ? json(result) : json({ error: "not_found" }, 404);
  });
}
