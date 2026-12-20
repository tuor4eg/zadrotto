"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { saveSeasonalSkinSettings } from "@/db/queries/seasonal-skins";
import { logActivity } from "@/lib/activity-logs/server";
import { requireAdminUser } from "@/lib/auth/admin-auth";
import { parseMoscowDateTimeLocal } from "@/lib/common/moscow-time";
import { parseEffects } from "@/lib/seasonal-skins/snowflake";
import { isSkinId } from "@/lib/seasonal-skins/model";

const SETTINGS_PATH = "/admin/settings/seasonal-skins";

function optionalDate(value: FormDataEntryValue | null) {
  return value === "" || value === null ? null : parseMoscowDateTimeLocal(value);
}

export async function updateSeasonalSkinSettingsAction(form: FormData) {
  const admin = await requireAdminUser();
  const enabled = form.get("enabled") === "on";
  const skinId = String(form.get("skinId") ?? "") || null;
  if (skinId === null ? enabled : !isSkinId(skinId)) {
    redirect(`${SETTINGS_PATH}?error=skin`);
  }

  const startsAt = optionalDate(form.get("startsAt"));
  const endsAt = optionalDate(form.get("endsAt"));
  if (Number.isNaN(startsAt?.getTime()) || Number.isNaN(endsAt?.getTime()) ||
      (startsAt && endsAt && startsAt >= endsAt)) {
    redirect(`${SETTINGS_PATH}?error=period`);
  }

  const effects = skinId === "new-year" ? parseEffects(form) : undefined;
  if (effects === null) redirect(`${SETTINGS_PATH}?error=effects`);
  const tagIds = skinId === "new-year" ? [...new Set(form.getAll("quoteTagId").map(Number))] : undefined;
  if (tagIds?.some(id => !Number.isInteger(id) || id <= 0 || id > 2147483647) ||
      !await saveSeasonalSkinSettings(admin.id, { enabled, skinId, startsAt, endsAt, snowflakeEffects: effects }, tagIds)) {
    redirect(`${SETTINGS_PATH}?error=tags`);
  }
  await logActivity({
    action: "seasonal-skins.updated",
    actorType: "admin",
    adminUserId: admin.id,
    entityType: "seasonal-skins",
    entityId: 1,
    entityLabel: "Сезонное оформление",
    message: "Настройки сезонного оформления изменены.",
    metadata: { effects, tagIds, enabled, skinId, startsAt: startsAt?.toISOString(), endsAt: endsAt?.toISOString() },
  });
  revalidatePath(SETTINGS_PATH);
  redirect(`${SETTINGS_PATH}?updated=1`);
}
