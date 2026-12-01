export type AlbumTrack = {
  trackMbid: string;
  disc: number;
  position: number;
  number: string;
  title: string;
  durationMs: number | null;
};

export function getAlbumTracklist(facts: Record<string, unknown>): AlbumTrack[] | null {
  if (!Array.isArray(facts.tracklist)) return null;
  return facts.tracklist.filter((value): value is AlbumTrack => {
    if (!value || typeof value !== "object") return false;
    const track = value as Record<string, unknown>;
    return typeof track.trackMbid === "string" && typeof track.title === "string"
      && typeof track.number === "string" && Number.isSafeInteger(track.disc) && Number.isSafeInteger(track.position)
      && (track.durationMs === null || typeof track.durationMs === "number" && Number.isFinite(track.durationMs) && track.durationMs >= 0);
  }).sort((a, b) => a.disc - b.disc || a.position - b.position);
}

export function formatTrackDuration(durationMs: number | null): string {
  if (durationMs === null) return "—";
  const seconds = Math.floor(durationMs / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
