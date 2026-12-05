import type { MediaItemDuplicateMatch } from "@/lib/media/media-item-duplicates";
import type { ImportedCollectionEntry } from "../types";
import type { Resolution } from "./resolve";

export async function reviewArchiveDuplicates(
  entries: readonly ImportedCollectionEntry[],
  results: Resolution[],
  lookup: (inputs: { title: string; originalTitle: string | null; aliases: string[] }[]) => Promise<MediaItemDuplicateMatch[][]>,
) {
  const external = results.flatMap((result, index) => result.status === "external"
    ? [{
      index,
      names: {
        title: entries[index].title,
        originalTitle: entries[index].originalTitle ?? null,
        aliases: [result.candidate.title, result.candidate.originalTitle].filter((title): title is string => Boolean(title)),
      },
    }] : []);
  if (!external.length) return results;

  const reviewed = [...results];
  const matches = await lookup(external.map(({ names }) => names));
  for (const [offset, { index }] of external.entries()) {
    if (matches[offset].length) {
      reviewed[index] = {
        status: "archive_review",
        candidates: matches[offset].map(({ id, title, originalTitle, releaseYear, mediaType }) => ({
          mediaItemId: id, title, originalTitle, releaseYear, mediaType, externalId: null,
        })),
      };
    }
  }
  return reviewed;
}
