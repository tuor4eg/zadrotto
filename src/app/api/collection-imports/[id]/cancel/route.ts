import { cancelCollectionImport } from "@/db/queries/collection-imports";
import { authorRequest, json, validImportId } from "@/lib/collection-import/http-api";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return authorRequest(request, async (authorId) => {
    const { id } = await params;
    const result = validImportId(id) ? await cancelCollectionImport(authorId, id) : "not_found";
    return result === "ok" ? json({ status: "cancelled" }) : json({ error: result }, result === "not_found" ? 404 : 409);
  });
}
