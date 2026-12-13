import { COLLECTION_IMPORT_LIMIT_FIELDS, isCollectionImportLimit, isKinopoiskRequestTimeoutSeconds, type CollectionImportLimitKey } from "@/lib/collection-import/settings";
import { updateCollectionImportSettings } from "@/db/queries/collection-imports";
import { getCurrentAdminUser } from "@/lib/auth/admin-auth";
import { json, jsonObject, sameOrigin } from "@/lib/collection-import/http-api";

export async function PATCH(request: Request) {
  const admin = await getCurrentAdminUser();
  if (!admin) return json({ error: "authorization-required" }, 401);
  if (!sameOrigin(request)) return json({ error: "invalid-origin" }, 403);
  const body = await jsonObject(request);
  if (typeof body?.enabled !== "boolean") return json({ error: "invalid-setting" }, 400);
  if (body.kinopoiskRequestTimeoutSeconds !== undefined && !isKinopoiskRequestTimeoutSeconds(body.kinopoiskRequestTimeoutSeconds)) return json({ error: "invalid-setting" }, 400);
  const limits: Partial<Record<CollectionImportLimitKey, number>> = {};
  for (const { key } of COLLECTION_IMPORT_LIMIT_FIELDS) {
    if (body[key] === undefined) continue;
    if (!isCollectionImportLimit(key, body[key])) return json({ error: "invalid-setting" }, 400);
    limits[key] = body[key];
  }
  await updateCollectionImportSettings(admin.id, { ...limits, enabled: body.enabled, kinopoiskRequestTimeoutSeconds: body.kinopoiskRequestTimeoutSeconds as number | undefined });
  return json({ enabled: body.enabled });
}
