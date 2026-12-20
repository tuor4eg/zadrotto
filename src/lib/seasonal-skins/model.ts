import type { SnowflakeSettings } from "./snowflake";

export const SKIN_NAMES = { "new-year": "Новый год" } as const;
export type SeasonalSkinId = keyof typeof SKIN_NAMES;

export type SeasonalSkinSettings = {
  snowflakeEffects?: SnowflakeSettings | null;
  enabled: boolean;
  skinId: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
};

export type SeasonalSkinState = {
  snowflakeEffects?: SnowflakeSettings;
  activeSkinId: SeasonalSkinId | null;
  nextTransitionAt: string | null;
  serverTime: string;
  preview: boolean;
};

export function isSkinId(value: unknown): value is SeasonalSkinId {
  return typeof value === "string" && Object.hasOwn(SKIN_NAMES, value);
}

export function getSkinStatus(settings: SeasonalSkinSettings, now = new Date()) {
  if (!settings.enabled) return "disabled";
  if (!isSkinId(settings.skinId)) return "unavailable";
  if (settings.endsAt && now >= settings.endsAt) return "ended";
  if (settings.startsAt && now < settings.startsAt) return "scheduled";
  return "active";
}

export function resolveSkinState(
  settings: SeasonalSkinSettings,
  now: Date,
  authorizedPreviewId?: unknown,
): SeasonalSkinState {
  const serverTime = now.toISOString();
  if (isSkinId(authorizedPreviewId)) {
    return { activeSkinId: authorizedPreviewId, serverTime, preview: true, nextTransitionAt: null };
  }
  const status = getSkinStatus(settings, now);
  const transition = status === "scheduled" ? settings.startsAt : status === "active" ? settings.endsAt : null;
  return {
    activeSkinId: status === "active" && isSkinId(settings.skinId) ? settings.skinId : null,
    serverTime,
    preview: false,
    nextTransitionAt: transition?.toISOString() ?? null,
  };
}
