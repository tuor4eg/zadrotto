"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isKinopoiskRequestTimeoutSeconds } from "@/lib/collection-import/settings";
import { updateCollectionImportSettings as saveSettings } from "@/db/queries/collection-imports";
import { requireAdminUser } from "@/lib/auth/admin-auth";

export async function updateCollectionImportSettings(form: FormData) {
  const admin = await requireAdminUser();
  const timeout = Number(form.get("kinopoiskRequestTimeoutSeconds"));
  if (!isKinopoiskRequestTimeoutSeconds(timeout)) redirect("/admin/settings/collection-imports?error=timeout");
  await saveSettings(admin.id, { enabled: form.get("enabled") === "on", kinopoiskRequestTimeoutSeconds: timeout });
  revalidatePath("/admin/settings/collection-imports");
  redirect("/admin/settings/collection-imports?updated=1");
}
