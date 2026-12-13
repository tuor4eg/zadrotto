import { confirmCollectionImport } from "@/db/queries/collection-imports";
import { parseImportConfirmation } from "@/lib/collection-import/confirmation";
import { authorRequest, json, jsonObject, validImportId } from "@/lib/collection-import/http-api";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return authorRequest(request, async authorId => {
    const { id } = await context.params;
    if (!validImportId(id)) return json({ error: "not_found" }, 404);
    const input = parseImportConfirmation(await jsonObject(request, 2_000_000));
    if (!input) return json({ error: "invalid_choices" }, 400);
    const result = await confirmCollectionImport(authorId, id, input);
    if (result.kind === "ok") return json({ id: result.id }, 202);
    return json({ error: result.kind }, result.kind === "not_found" ? 404 : result.kind === "invalid_choices" ? 400 : ["disabled", "queue_full"].includes(result.kind) ? 503 : 409);
  });
}
