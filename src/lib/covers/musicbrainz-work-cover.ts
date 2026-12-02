import { createCoverCandidateToken } from "./candidates";
import { isSafeMusicBrainzCaaUrl } from "./musicbrainz-caa";
import type { CoverCandidate, SignedCoverCandidate } from "./types";

export function getMusicBrainzWorkCover(posterSourceUrl: string | null, title: string): SignedCoverCandidate | null {
  if (!posterSourceUrl || !isSafeMusicBrainzCaaUrl(posterSourceUrl)) return null;
  const url = new URL(posterSourceUrl);
  const releaseMbid = url.pathname.split("/")[2];
  const coverId = url.searchParams.get("coverId");
  if (url.hostname !== "coverartarchive.org" || url.pathname !== `/release/${releaseMbid}` ||
    (coverId !== null && !/^[1-9]\d*$/.test(coverId))) return null;
  const candidate: CoverCandidate = {
    id: `caa:${releaseMbid}:${coverId ?? "front"}`,
    provider: "musicbrainz",
    title,
    imageUrl: `https://coverartarchive.org/release/${releaseMbid}/${coverId ?? "front"}`,
    sourcePageUrl: `https://musicbrainz.org/release/${releaseMbid}`,
  };
  return { ...candidate, token: createCoverCandidateToken(candidate) };
}
