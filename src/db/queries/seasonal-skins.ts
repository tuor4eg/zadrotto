import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { seasonalSkinSettings as skins, newYearQuoteTags, tags } from "@/db/schema";
import type { SeasonalSkinSettings } from "@/lib/seasonal-skins/model";

export async function getSeasonalSkinSettings(): Promise<SeasonalSkinSettings> {
  const [settings] = await db.select({
    snowflakeEffects: skins.snowflakeEffects,
    enabled: skins.enabled,
    skinId: skins.skinId,
    startsAt: skins.startsAt,
    endsAt: skins.endsAt,
  }).from(skins).where(eq(skins.id, 1));
  return settings ? { ...settings, snowflakeEffects: settings.snowflakeEffects ?? undefined } : { enabled: false, skinId: null, startsAt: null, endsAt: null };
}

export function getNewYearQuoteTags() {
  return db.select({ id: tags.id, title: tags.title }).from(newYearQuoteTags)
    .innerJoin(tags, eq(tags.id, newYearQuoteTags.tagId)).orderBy(tags.title);
}

export async function saveSeasonalSkinSettings(adminId: number, settings: SeasonalSkinSettings, tagIds?: number[]) {
  const values = { ...settings, updatedByAdminId: adminId, updatedAt: new Date() };
  return db.transaction(async tx => {
    if (tagIds?.length) {
      const existing = await tx.select({ id: tags.id }).from(tags).where(inArray(tags.id, tagIds)).for("key share");
      if (existing.length !== tagIds.length) return false;
    }
    await tx.insert(skins).values({ id: 1, ...values })
      .onConflictDoUpdate({ target: skins.id, set: values });
    if (tagIds) {
      await tx.delete(newYearQuoteTags);
      if (tagIds.length) await tx.insert(newYearQuoteTags).values(tagIds.map(tagId => ({ tagId })));
    }
    return true;
  });
}
