import { validateMusicBrainzId } from "./musicbrainz-adapter";

export const MUSICBRAINZ_AUTHOR_ROLES = {
  composer: "composer",
  lyricist: "lyricist",
  librettist: "librettist",
  writer: "music_writer",
} as const;
export type MusicBrainzAuthorRole = typeof MUSICBRAINZ_AUTHOR_ROLES[keyof typeof MUSICBRAINZ_AUTHOR_ROLES];
export type MusicBrainzWorkCredit = { externalId: string; roleCode: MusicBrainzAuthorRole | "musician"; creditName?: string };

const VARIOUS_ARTISTS = "89ad4ac3-39f7-470e-963a-56509c546377";
const authorRoles = new Map<string, MusicBrainzAuthorRole>(Object.entries(MUSICBRAINZ_AUTHOR_ROLES));

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function artistId(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    return validateMusicBrainzId(value);
  } catch {
    return null;
  }
}

export function musicBrainzWorkCreditKey(credit: MusicBrainzWorkCredit) {
  return `${credit.externalId}:${credit.roleCode}`;
}

export function musicBrainzReleaseGroupPerformers(value: unknown): MusicBrainzWorkCredit[] {
  return array(value).flatMap(credit => {
    const artist = object(credit);
    const externalId = artistId(artist.id);
    return externalId && externalId !== VARIOUS_ARTISTS ? [{ externalId, roleCode: "musician", ...creditName(artist) }] : [];
  });
}

function creditName(artist: Record<string, unknown>) {
  return typeof artist.name === "string" && artist.name.trim() ? { creditName: artist.name.trim() } : {};
}

function authorRelationships(value: unknown): MusicBrainzWorkCredit[] {
  return array(object(value).relations).flatMap(value => {
    const relation = object(value);
    const roleCode = typeof relation.type === "string" ? authorRoles.get(relation.type) : undefined;
    const artist = object(relation.artist);
    const externalId = artistId(artist.id);
    return roleCode && externalId && externalId !== VARIOUS_ARTISTS ? [{ externalId, roleCode, ...creditName(artist) }] : [];
  });
}

/** The tracklist normalizer has already verified that the response contains all tracks. */
export function musicBrainzReleaseAuthors(payload: unknown): MusicBrainzWorkCredit[] {
  const release = object(payload);
  const authors = new Map<string, MusicBrainzWorkCredit>();
  for (const credit of [...authorRelationships(release), ...authorRelationships(release["release-group"])]) {
    authors.set(musicBrainzWorkCreditKey(credit), credit);
  }

  const byTrack = new Map<string, Map<string, MusicBrainzWorkCredit>>();
  for (const value of array(release.media)) {
    const medium = object(value);
    for (const value of [medium.pregap, ...array(medium.tracks), ...array(medium["data-tracks"])]) {
      const track = object(value);
      const id = artistId(track.id);
      if (!id) continue;
      const recording = object(track.recording);
      const credits = byTrack.get(id) ?? new Map<string, MusicBrainzWorkCredit>();
      byTrack.set(id, credits);
      const works = array(recording.relations).flatMap(value => {
        const relation = object(value);
        return relation.type === "performance" ? authorRelationships(relation.work) : [];
      });
      for (const credit of [...authorRelationships(recording), ...works]) {
        credits.set(musicBrainzWorkCreditKey(credit), credit);
      }
    }
  }

  const coverage = new Map<string, { credit: MusicBrainzWorkCredit; tracks: number }>();
  for (const credits of byTrack.values()) {
    for (const [key, credit] of credits) {
      coverage.set(key, { credit, tracks: (coverage.get(key)?.tracks ?? 0) + 1 });
    }
  }
  for (const [key, { credit, tracks }] of coverage) {
    if (2 * tracks >= byTrack.size) authors.set(key, credit);
  }
  return [...authors.values()];
}
