import { getSeasonalSkinSettings } from "@/db/queries/seasonal-skins";
import { getCurrentAdminUser } from "@/lib/auth/admin-auth";
import { isSkinId, resolveSkinState } from "@/lib/seasonal-skins/model";

export async function GET(request: Request) {
  const preview = new URL(request.url).searchParams.get("preview");
  const authorizedPreview = isSkinId(preview) && await getCurrentAdminUser() ? preview : null;
  const settings = await getSeasonalSkinSettings();
  return Response.json({ ...resolveSkinState(settings, new Date(), authorizedPreview), snowflakeEffects: settings.snowflakeEffects }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
