import { startCollectionImport } from "@/db/queries/collection-imports";
import { authorRequest, json, startResponse, validImportId } from "@/lib/collection-import/http-api";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return authorRequest(request, async (authorId) => {
    const { id } = await params;
    return validImportId(id) ? startResponse(await startCollectionImport(authorId, { retryId: id })) : json({ error: "not_found" }, 404);
  });
}
