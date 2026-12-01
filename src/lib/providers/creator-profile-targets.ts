import type { SnapshotDescriptor } from "./types";

export type CreatorProfileTarget = {
  provider: "musicbrainz" | "fantlab" | "tmdb" | "igdb" | "rawg" | "anilist" | "comic-vine" | "roblox";
  resourceType: "artist" | "author" | "person" | "company" | "network" | "developer" | "publisher" | "user" | "group";
  externalId: string;
};
export const CREATOR_PROFILE_KINDS = [
  { provider: "musicbrainz", resourceType: "artist", bindingPrefix: "" },
  { provider: "roblox", resourceType: "user", bindingPrefix: "user:" },
  { provider: "roblox", resourceType: "group", bindingPrefix: "group:" },
  { provider: "comic-vine", resourceType: "person", bindingPrefix: "person:" },
  { provider: "comic-vine", resourceType: "publisher", bindingPrefix: "publisher:" },
  { provider: "anilist", resourceType: "person", bindingPrefix: "person:" },
  { provider: "fantlab", resourceType: "author", bindingPrefix: "" },
  { provider: "tmdb", resourceType: "person", bindingPrefix: "person:" },
  { provider: "tmdb", resourceType: "company", bindingPrefix: "company:" },
  { provider: "tmdb", resourceType: "network", bindingPrefix: "network:" },
  { provider: "igdb", resourceType: "company", bindingPrefix: "company:" },
  { provider: "rawg", resourceType: "developer", bindingPrefix: "developer:" },
  { provider: "rawg", resourceType: "publisher", bindingPrefix: "publisher:" },
] as const;
export const CREATOR_FIELDS_FILL_RESOURCES = {
  anilist: "person",
  "comic-vine": ["person", "publisher"],
  fantlab: "author",
  igdb: "company",
  tmdb: "person",
} as const satisfies Partial<Record<CreatorProfileTarget["provider"], CreatorProfileTarget["resourceType"] | readonly CreatorProfileTarget["resourceType"][]>>;

export const IGDB_COMPANY_PROFILE_FIELDS = "*,logo.*,websites.*";
const IGDB_COMPANY_DATES_FIELDS = `${IGDB_COMPANY_PROFILE_FIELDS},start_date_format.format`;
export function parseCreatorProfileTarget(value: unknown): CreatorProfileTarget {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_CREATOR_PROFILE_TARGET");
  const row = value as Record<string, unknown>;
  const { provider, resourceType, externalId } = row;
  if (typeof externalId !== "string" || (provider === "musicbrainz"
    ? !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(externalId)
    : !/^[1-9]\d*$/.test(externalId) || !Number.isSafeInteger(Number(externalId)))
    || !CREATOR_PROFILE_KINDS.some(kind => kind.provider === provider && kind.resourceType === resourceType)) throw new Error("INVALID_CREATOR_PROFILE_TARGET");
  return { provider, resourceType, externalId } as CreatorProfileTarget;
}
export function creatorProfileTargetFromBinding(binding: { provider: string; externalCreatorId: string }): CreatorProfileTarget | null {
  const kind = CREATOR_PROFILE_KINDS.find(kind => kind.provider === binding.provider && binding.externalCreatorId.startsWith(kind.bindingPrefix));
  if (!kind) return null;
  try {
    return parseCreatorProfileTarget({ provider: kind.provider, resourceType: kind.resourceType, externalId: binding.externalCreatorId.slice(kind.bindingPrefix.length) });
  } catch { return null; }
}
export function creatorProfileDescriptor(input: CreatorProfileTarget): SnapshotDescriptor {
  const target = parseCreatorProfileTarget(input);
  if (target.provider === "musicbrainz") return { providerCode: "musicbrainz", resourceType: "artist", externalId: target.externalId, apiMethod: "artist.photo", requestParams: { version: 3, sources: ["P18", "P373", "commons-links", "P434", "verified-name-category"] } };
  if (target.provider === "roblox") return { providerCode: "roblox", resourceType: target.resourceType, externalId: target.externalId, apiMethod: "profile.details", requestParams: { version: 1 } };
  if (target.provider === "comic-vine") return { providerCode: "comic-vine", resourceType: target.resourceType, externalId: target.externalId, apiMethod: `${target.resourceType}.details`, requestParams: { version: 1 } };
  if (target.provider === "anilist") return { providerCode: "anilist", resourceType: "person", externalId: target.externalId, apiMethod: "staff.image", requestParams: { version: 1 } };
  if (target.provider === "fantlab") return { providerCode: "fantlab", resourceType: "author", externalId: target.externalId, apiMethod: "autor.get", requestParams: { biography: 1, awards: 1 } };
  if (target.provider === "tmdb" && target.resourceType === "person") return { providerCode: "tmdb", resourceType: "person", externalId: target.externalId, apiMethod: "person.details", requestParams: { language: "ru-RU" } };
  return { providerCode: target.provider, resourceType: target.resourceType, externalId: target.externalId,
    apiMethod: target.provider === "igdb" ? "companies" : target.resourceType === "company" ? "companies.get" : `${target.resourceType}s.get`,
    requestParams: target.provider === "igdb" ? { fields: IGDB_COMPANY_PROFILE_FIELDS } : {} };
}

export function creatorFillDatesDescriptor(target: CreatorProfileTarget): SnapshotDescriptor {
  const descriptor = creatorProfileDescriptor(target);
  if (target.provider === "anilist") return { ...descriptor, apiMethod: "staff.dates" };
  if (target.provider === "igdb") return { ...descriptor, requestParams: { fields: IGDB_COMPANY_DATES_FIELDS } };
  if (target.provider === "comic-vine") {
    const fields = target.resourceType === "publisher" ? "id,name,deck,description" : "id,name,birth,death";
    return { ...descriptor, requestParams: { ...descriptor.requestParams, field_list: fields } };
  }
  return descriptor;
}
