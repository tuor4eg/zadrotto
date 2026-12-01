import { JobError } from "@/lib/jobs/types";
import { validateMusicBrainzId, type MusicBrainzTrack } from "./musicbrainz-adapter";
export const MUSICBRAINZ_TRACKLIST_JOB = "media.musicbrainz-tracklists";
export class MusicBrainzTracklistError extends Error {
  constructor(readonly code: string, readonly transient = false, readonly retryAfterSeconds = 0) { super(code); }
}
const bad = () => new MusicBrainzTracklistError("invalid-release-response");
const object = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const integer = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && Number(v) >= min;
function mbid(v: unknown) { if (typeof v !== "string") throw bad(); try { return validateMusicBrainzId(v); } catch { throw bad(); } }
function credits(value: unknown): MusicBrainzTrack["artistCredit"] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw bad();
  return value.map(value => {
    const row = object(value), artist = object(row.artist);
    if (typeof row.name !== "string" || !row.name.trim() || row.joinphrase !== undefined && typeof row.joinphrase !== "string") throw bad();
    return { artistMbid: mbid(artist.id), name: row.name, joinPhrase: typeof row.joinphrase === "string" ? row.joinphrase : "" };
  });
}
/** An omitted/non-complete track collection must never become a successful empty list. */
export function normalizeMusicBrainzTracklist(payload: unknown, releaseMbid: string): MusicBrainzTrack[] {
  const release = object(payload);
  if (mbid(release.id) !== mbid(releaseMbid) || typeof release.title !== "string" || !release.title.trim() || !Array.isArray(release.media)) throw bad();
  const result: MusicBrainzTrack[] = [], seen = new Map<string, string>(), discs = new Set<number>();
  for (const value of release.media) {
    const medium = object(value);
    if (!integer(medium.position, 1) || discs.has(medium.position) || !integer(medium["track-count"])) throw bad();
    discs.add(medium.position);
    const audio = medium.tracks === undefined && medium["track-count"] === 0 ? [] : medium.tracks;
    if (!Array.isArray(audio) || audio.length !== medium["track-count"] || medium["track-offset"] !== undefined && medium["track-offset"] !== 0) throw bad();
    const audioIds = new Set(audio.map(value => mbid(object(value).id)));
    if (audioIds.size !== audio.length || audio.some(value => !integer(object(value).position, 1))) throw bad();
    if (medium.pregap !== undefined && object(medium.pregap).position !== 0) throw bad();
    const data = medium["data-tracks"] ?? [];
    if (!Array.isArray(data) || data.some(value => !integer(object(value).position, 1))) throw bad();
    const positions = new Set<number>();
    const tracks = [...(medium.pregap === undefined ? [] : [medium.pregap]), ...audio, ...data];
    for (const value of tracks) {
      const track = object(value), recording = object(track.recording);
      if (track.recording === undefined || track["artist-credit"] === undefined && recording["artist-credit"] === undefined || !integer(track.position) || typeof track.number !== "string" || typeof track.title !== "string" || !track.title.trim()
        || track.length != null && !integer(track.length)) throw bad();
      const normalized: MusicBrainzTrack = { trackMbid: mbid(track.id), recordingMbid: recording.id == null ? null : mbid(recording.id),
        disc: medium.position, position: track.position, number: track.number, title: track.title,
        durationMs: track.length == null ? null : track.length as number, artistCredit: credits(track["artist-credit"] ?? recording["artist-credit"]) };
      const serialized = JSON.stringify(normalized), previous = seen.get(normalized.trackMbid);
      if (previous && previous !== serialized) throw bad();
      if (!previous) {
        if (positions.has(normalized.position)) throw bad();
        positions.add(normalized.position); seen.set(normalized.trackMbid, serialized); result.push(normalized);
      }
    }
    const positive = [...positions].filter(position => position > 0);
    if (positive.some(position => position > positive.length)) throw bad();
  }
  return result.sort((a, b) => a.disc - b.disc || a.position - b.position || a.trackMbid.localeCompare(b.trackMbid));
}
export type TracklistCheckpoint = { attempts: number; processed: number; cached: number; failed: number; stage?: string; albumsProcessed?: number; startedAt?: string };
export type TracklistPayload = { limit: number; maxAlbums: number; maxRuntimeSeconds: number; checkpoint?: TracklistCheckpoint };
export function parseMusicBrainzTracklistPayload(value: unknown): TracklistPayload {
  const row = object(value), limit = row.limit ?? 25;
  const maxAlbums = row.maxAlbums ?? 100, maxRuntimeSeconds = row.maxRuntimeSeconds ?? 120;
  if (!integer(maxAlbums, 1) || maxAlbums > 1000 || !integer(maxRuntimeSeconds, 10) || maxRuntimeSeconds > 240) throw new JobError("invalid-payload", "Некорректные бюджеты треклистов.", { retryable: false });
  if (!value || Array.isArray(value) || typeof value !== "object" || !integer(limit, 1) || limit > 200 || Object.keys(row).some(k => !["limit", "maxAlbums", "maxRuntimeSeconds", "checkpoint"].includes(k))) throw new JobError("invalid-payload", "Некорректные параметры загрузки треклистов.", { retryable: false });
  if (row.checkpoint === undefined) return { limit, maxAlbums, maxRuntimeSeconds };
  const cp = object(row.checkpoint);
  if (![cp.attempts, cp.processed, cp.cached, cp.failed].every(v => integer(v)) || Number(cp.attempts) > limit
    || cp.albumsProcessed !== undefined && (!integer(cp.albumsProcessed) || cp.albumsProcessed > maxAlbums)
    || cp.startedAt !== undefined && (typeof cp.startedAt !== "string" || !Number.isFinite(Date.parse(cp.startedAt)))
    || cp.stage !== undefined && typeof cp.stage !== "string" || Object.keys(cp).some(k => !["attempts", "processed", "cached", "failed", "stage", "albumsProcessed", "startedAt"].includes(k))) throw new JobError("invalid-payload", "Некорректные параметры загрузки треклистов.", { retryable: false });
  return { limit, maxAlbums, maxRuntimeSeconds, checkpoint: cp as TracklistCheckpoint };
}
export function tracklistRetryDelay(attempts: number, transient: boolean, retryAfterSeconds = 0) {
  return Math.max(retryAfterSeconds, transient ? Math.min(86400, 60 * 2 ** Math.min(11, Math.max(0, attempts - 1))) : 86400);
}
