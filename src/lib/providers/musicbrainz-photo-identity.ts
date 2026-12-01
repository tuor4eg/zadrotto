import { normalizeSearchText } from "@/lib/search/normalize";

export type MusicBrainzPhotoIdentity = {
  id: string;
  names: string[];
  birthDate: string | null;
  deathDate: string | null;
  discogsIds: string[];
};
function object(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
export function wikidataClaimValues(entity: unknown, property: string): unknown[] {
  const claims = object(object(entity).claims)[property];
  return Array.isArray(claims) ? claims.filter(claim => object(claim).rank !== "deprecated")
    .map(claim => object(object(object(claim).mainsnak).datavalue).value) : [];
}
function knownDates(entity: unknown, property: string): string[] {
  return wikidataClaimValues(entity, property).flatMap(value => {
    const date = object(value);
    const match = typeof date.time === "string" ? /^\+(\d{4}-\d{2}-\d{2})T/.exec(date.time) : null;
    if (date.calendarmodel !== "http://www.wikidata.org/entity/Q1985727" || !match) return [];
    const length = date.precision === 11 ? 10 : date.precision === 10 ? 7 : date.precision === 9 ? 4 : 0;
    return length ? [match[1].slice(0, length)] : [];
  });
}
export function musicBrainzPhotoSearchNames(names: readonly string[]) {
  const unique = new Map<string, string>();
  const variants = names.flatMap(value => {
    const withoutNickname = value.replace(/«[^»]*»|“[^”]*”|"[^"]*"/g, " ").replace(/\s+/g, " ").trim();
    return withoutNickname !== value.trim() && withoutNickname.split(" ").length >= 2 ? [value, withoutNickname] : [value];
  });
  for (const value of variants) {
    const name = value.trim(); const key = normalizeSearchText(name);
    if (name.length >= 3 && name.length <= 200 && !unique.has(key)) unique.set(key, name);
  }
  return [...unique.values()].slice(0, 8);
}
/** Names discover candidates; only independent identity evidence allows automatic use. */
export function confirmMusicBrainzPhotoIdentity(identity: MusicBrainzPhotoIdentity, entity: unknown): "mbid" | "discogs" | "name-birth-date" | null {
  if (!wikidataClaimValues(entity, "P31").some(value => object(value).id === "Q5")) return null;
  const mbids = wikidataClaimValues(entity, "P434").filter((value): value is string => typeof value === "string").map(value => value.toLowerCase());
  if (mbids.some(value => value !== identity.id.toLowerCase())) return null;
  const births = knownDates(entity, "P569"), deaths = knownDates(entity, "P570");
  const full = (value: string | null): value is string => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
  const conflicts = (expected: string | null, dates: string[]) => expected && /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(expected)
    && dates.some(value => { const length = Math.min(value.length, expected.length); return value.slice(0, length) !== expected.slice(0, length); });
  if (conflicts(identity.birthDate, births) || conflicts(identity.deathDate, deaths)) return null;
  const discogs = wikidataClaimValues(entity, "P1953").filter((value): value is string => typeof value === "string");
  if (identity.discogsIds.length && discogs.some(value => !identity.discogsIds.includes(value))) return null;
  if (mbids.includes(identity.id.toLowerCase())) return "mbid";
  if (discogs.some(value => identity.discogsIds.includes(value))) return "discogs";
  const row = object(entity);
  const names = [...Object.values(object(row.labels)).map(label => object(label).value),
    ...Object.values(object(row.aliases)).flatMap(aliases => Array.isArray(aliases) ? aliases.map(alias => object(alias).value) : [])]
    .filter((value): value is string => typeof value === "string").map(normalizeSearchText);
  const matchesName = musicBrainzPhotoSearchNames(identity.names).some(name => names.includes(normalizeSearchText(name)));
  return matchesName && full(identity.birthDate) && births.includes(identity.birthDate) ? "name-birth-date" : null;
}
