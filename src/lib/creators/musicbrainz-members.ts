import type { MusicBrainzArtist, MusicBrainzRow, MusicBrainzCreatorProfile } from "@/lib/providers/musicbrainz-adapter";
import type { MusicBrainzWorkCredit } from "@/lib/providers/musicbrainz-work-authors";
import { normalizeSearchText } from "@/lib/search/normalize";
import { creatorDatesOutOfOrder, isCreatorDate, isCreatorYear } from "./life-dates";

export type MusicBrainzCreatorReference = { externalId: string; name: string; roleCode: MusicBrainzWorkCredit["roleCode"]; position: number; profile?: MusicBrainzCreatorProfile; specialties?: string[] };

/** Relation periods remain in metadata; one identity has one creator occurrence. */
export function musicBrainzMemberReferences(members: MusicBrainzRow[]): MusicBrainzCreatorReference[] {
  const unique = new Map<string, MusicBrainzCreatorReference>();
  for (const member of members) {
    if (typeof member.name !== "string") throw new Error("INVALID_MUSICBRAINZ_CREATORS");
    if (!unique.has(member.id)) unique.set(member.id, { externalId: member.id, name: member.name, roleCode: "musician", position: unique.size });
  }
  return [...unique.values()];
}

function normalizedDate(value: unknown): string | null {
  if (isCreatorYear(value) || isCreatorDate(value)) return value;
  if (typeof value === "string" && /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(value) && isCreatorYear(value.slice(0, 4))) return value.slice(0, 4);
  return null;
}

export function normalizeMusicBrainzCreatorProfile(profile: MusicBrainzCreatorProfile) {
  if (typeof profile.name !== "string" || !profile.name.trim()) throw new Error("INVALID_MUSICBRAINZ_CREATORS");
  const name = profile.name.trim();
  const typeCode: "person" | "collective" | null = profile.artist_type === "Person" ? "person" : profile.artist_type === "Group" ? "collective" : null;
  const aliases = profile.aliases.filter(alias => typeof alias.locale === "string" && /^ru(?:[-_]|$)/i.test(alias.locale) && typeof alias.name === "string" && alias.name.trim() && alias.name.trim().length <= 200);
  aliases.sort((a, b) => Number(b.is_primary === true) - Number(a.is_primary === true) || compare(normalizeSearchText(a.name!), normalizeSearchText(b.name!)) || compare(a.name!, b.name!));
  const nameRu = aliases[0]?.name?.trim() ?? null;
  let birthDate = typeCode ? normalizedDate(profile.begin_date) : null;
  let deathDate = typeCode === "person" ? normalizedDate(profile.end_date) : null;
  if (creatorDatesOutOfOrder(birthDate, deathDate)) { birthDate = null; deathDate = null; }
  return { name, originalName: name, nameRu, nameRuSource: nameRu ? "provider" as const : null, typeCode, birthDate, deathDate };
}

function compare(a: string, b: string) { return a < b ? -1 : a > b ? 1 : 0; }

const specialtyAttributes: Record<string, string> = {
  vocals: "vocals", vocal: "vocals", "lead vocals": "lead-vocals", "lead vocal": "lead-vocals",
  "backing vocals": "backing-vocals", "background vocals": "backing-vocals", guitar: "guitar",
  "electric guitar": "guitar", "acoustic guitar": "guitar", "lead guitar": "guitar", "rhythm guitar": "guitar",
  bass: "bass", "bass guitar": "bass", "electric bass guitar": "bass", drums: "drums", "drum set": "drums", keyboards: "keyboards", keyboard: "keyboards",
};

export function musicBrainzCreatorReferences(raw: MusicBrainzArtist): MusicBrainzCreatorReference[] {
  const profiles = new Map((raw.creatorProfiles ?? []).map(profile => [profile.id, profile]));
  const rows = [...(raw.artist_type === "Person" ? [raw] : []), ...raw.members];
  return musicBrainzMemberReferences(rows).map(reference => {
    const member = rows.find(row => row.id === reference.externalId)!;
    // Legacy member begin/end dates describe membership, never the person's life.
    const profile = profiles.get(reference.externalId) ?? (member === raw ? { ...raw, aliases: raw.aliases } : { id: member.id, name: member.name, artist_type: member.artist_type, aliases: [] });
    const specialties = musicBrainzMemberSpecialties(raw.members, reference.externalId);
    return { ...reference, profile, ...(specialties.length ? { specialties } : {}) };
  });
}

export function musicBrainzMemberSpecialties(members: MusicBrainzRow[], externalId: string): string[] {
  return [...new Set(members.filter(row => row.id === externalId).flatMap(row => Array.isArray(row.attributes) ? row.attributes : []).flatMap(attribute => {
      const value = typeof attribute === "string" ? specialtyAttributes[normalizeSearchText(attribute).trim()] : undefined;
      return value ? [value] : [];
    }))];
}

export type MusicBrainzMembershipPeriod = {
  beginYear: number | null;
  endYear: number | null;
  work: string[];
};

export function musicBrainzMemberContributions(members: MusicBrainzRow[]) {
  const year = (value: unknown) => typeof value === "string" && /^[0-9]{4}(?:-|$)/.test(value) &&
    isCreatorYear(value.slice(0, 4)) ? Number(value.slice(0, 4)) : null;
  return musicBrainzMemberReferences(members).map(reference => ({
    externalId: reference.externalId,
    work: musicBrainzMemberSpecialties(members, reference.externalId),
    periods: members.filter(member => member.id === reference.externalId).map(member => ({
      beginYear: year(member.begin_date),
      endYear: year(member.end_date),
      work: musicBrainzMemberSpecialties([member], reference.externalId),
    })),
  }));
}
