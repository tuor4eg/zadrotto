import type { CoverImageType, CoverSourceInput } from "./types";

export function persistedCoverImageType(mediaType: string, source: CoverSourceInput): CoverImageType {
  if (mediaType === "music" && (source.provider === "musicbrainz" || source.provider === "fanart-tv")) {
    if (source.imageType === "logo" || source.imageType === "photo") return source.imageType;
  }
  return "cover";
}
