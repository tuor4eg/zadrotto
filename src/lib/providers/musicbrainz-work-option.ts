import { buildMusicBrainzCaaSourceUrl } from "@/lib/covers/musicbrainz-caa";
import { getMusicBrainzWorkCover } from "@/lib/covers/musicbrainz-work-cover";
import type { SignedCoverCandidate } from "@/lib/covers/types";
import { normalizeMusicBrainzAlbum, type MusicBrainzAlbum } from "./musicbrainz-adapter";

export type MusicBrainzWorkReleaseOption = {
  mbid: string;
  cover: SignedCoverCandidate | null;
  title: string;
  year: number | null;
  artists: string;
  disambiguation: string | null;
};

export function musicBrainzWorkReleaseOption(raw: MusicBrainzAlbum, includeCover = false): MusicBrainzWorkReleaseOption {
  const projection = normalizeMusicBrainzAlbum(raw);
  return {
    mbid: projection.externalId,
    cover: includeCover && raw.cover_release_mbid ? getMusicBrainzWorkCover(
      buildMusicBrainzCaaSourceUrl(raw.cover_release_mbid, raw.cover_id), projection.title ?? "Обложка релиза",
    ) : null,
    title: projection.title ?? "",
    year: projection.releaseYear,
    artists: raw.credits.map(credit => `${credit.credited_name || credit.name || ""}${credit.join_phrase ?? ""}`).join("").trim(),
    disambiguation: typeof raw.disambiguation === "string" ? raw.disambiguation : null,
  };
}
