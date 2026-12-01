import { matchesNormalizedSearch } from "@/lib/search/normalize";

type SearchableRelease = { name?: string | null; facts: Record<string, unknown> };

export function filterMusicDiscography<T extends SearchableRelease>(parts: readonly T[], query: string): T[] {
  return parts.filter(part => {
    const songs = Array.isArray(part.facts.tracklist) ? part.facts.tracklist.flatMap(track => {
      if (!track || typeof track !== "object" || Array.isArray(track)) return [];
      return typeof track.title === "string" ? [track.title] : [];
    }) : [];
    return matchesNormalizedSearch([part.name, ...songs], query);
  });
}
