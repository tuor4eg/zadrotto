/** Archive discography contains only official, original albums, EPs and singles. */
export function isImportableMusicBrainzRelease(raw: Record<string, unknown>): boolean {
  return raw.has_official_release === true
    && ["Album", "EP", "Single"].includes(String(raw.primary_type))
    && Array.isArray(raw.secondary_types) && raw.secondary_types.length === 0;
}
