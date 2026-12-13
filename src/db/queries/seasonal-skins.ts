import { eq } from "drizzle-orm";
import { db } from "@/db";
import { seasonalSkinSettings as skins } from "@/db/schema";
import type { SeasonalSkinSettings } from "@/lib/seasonal-skins/model";

export async function getSeasonalSkinSettings(): Promise<SeasonalSkinSettings> {
  const [settings] = await db.select({
    enabled: skins.enabled,
    skinId: skins.skinId,
    startsAt: skins.startsAt,
    endsAt: skins.endsAt,
  }).from(skins).where(eq(skins.id, 1));
  return settings ?? { enabled: false, skinId: null, startsAt: null, endsAt: null };
}

export async function saveSeasonalSkinSettings(adminId: number, settings: SeasonalSkinSettings) {
  const values = { ...settings, updatedByAdminId: adminId, updatedAt: new Date() };
  await db.insert(skins).values({ id: 1, ...values })
    .onConflictDoUpdate({ target: skins.id, set: values });
}
