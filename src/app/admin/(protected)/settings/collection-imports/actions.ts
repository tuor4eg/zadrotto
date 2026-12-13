"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { COLLECTION_IMPORT_LIMIT_FIELDS, isCollectionImportLimit, isKinopoiskRequestTimeoutSeconds, type CollectionImportLimitKey } from "@/lib/collection-import/settings";
import { updateCollectionImportSettings as saveSettings } from "@/db/queries/collection-imports";
import { requireAdminUser } from "@/lib/auth/admin-auth";

export async function updateCollectionImportSettings(form: FormData) {
  const admin = await requireAdminUser();
  const timeout = Number(form.get("kinopoiskRequestTimeoutSeconds"));
  if (!isKinopoiskRequestTimeoutSeconds(timeout)) redirect("/admin/settings/collection-imports?error=timeout");
  const limits: Partial<Record<CollectionImportLimitKey, number>> = {};
  for (const { key } of COLLECTION_IMPORT_LIMIT_FIELDS) {
    const value = Number(form.get(key));
    if (!isCollectionImportLimit(key, value)) redirect("/admin/settings/collection-imports?error=limits");
    limits[key] = value;
  }
  await saveSettings(admin.id, { ...limits, enabled: form.get("enabled") === "on", kinopoiskRequestTimeoutSeconds: timeout });
  revalidatePath("/admin/settings/collection-imports");
  redirect("/admin/settings/collection-imports?updated=1");
}
