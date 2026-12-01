import { normalizeSearchText } from "@/lib/search/normalize";

type DiscographyPart = { type: string; facts: Record<string, unknown> };
const MBID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function recordingId(track: unknown): string | null {
  if (!track || typeof track !== "object" || Array.isArray(track)) return null;
  const id = (track as Record<string, unknown>).recordingMbid;
  return typeof id === "string" && MBID.test(id) ? id.toLowerCase() : null;
}

/** Different editions often use distinct recording IDs for the same song. */
function songIdentity(track: unknown): string | null {
  if (!track || typeof track !== "object" || Array.isArray(track)) return null;
  const row = track as Record<string, unknown>;
  if (typeof row.title !== "string" || !normalizeSearchText(row.title)
    || !Array.isArray(row.artistCredit) || !row.artistCredit.length) return null;
  const artists: string[] = [];
  for (const credit of row.artistCredit) {
    if (!credit || typeof credit !== "object" || Array.isArray(credit)) return null;
    const id = (credit as Record<string, unknown>).artistMbid;
    if (typeof id !== "string" || !MBID.test(id)) return null;
    artists.push(id.toLowerCase());
  }
  // Keep version suffixes: a live/acoustic/remix title is a separate song candidate.
  return JSON.stringify([normalizeSearchText(row.title), [...new Set(artists)].sort()]);
}

function tracklist(facts: Record<string, unknown>): unknown[] | null {
  // An old edition's tracks cannot prove that the selected edition is redundant.
  if (typeof facts.releaseMbid === "string" && typeof facts.tracklistReleaseMbid === "string"
    && facts.releaseMbid.toLowerCase() !== facts.tracklistReleaseMbid.toLowerCase()) return null;
  return Array.isArray(facts.tracklist) ? facts.tracklist : null;
}

/** Presentation only: keep stored parts, ratings and reviews intact. */
export function getVisibleMusicDiscography<T extends DiscographyPart>(parts: readonly T[]): T[] {
  const albumRecordings = new Set<string>();
  const albumSongs = new Set<string>();
  for (const part of parts) {
    if (part.type !== "album" || part.facts.primaryType !== "Album") continue;
    for (const track of tracklist(part.facts) ?? []) {
      const id = recordingId(track);
      if (id) albumRecordings.add(id);
      const song = songIdentity(track);
      if (song) albumSongs.add(song);
    }
  }
  return parts.filter(part => {
    if (part.type !== "album" || !["EP", "Single"].includes(String(part.facts.primaryType))) return true;
    const tracks = tracklist(part.facts);
    if (!tracks?.length) return true;
    return tracks.some(track => {
      const id = recordingId(track);
      if (id && albumRecordings.has(id)) return false;
      const song = songIdentity(track);
      return !song || !albumSongs.has(song);
    });
  });
}
