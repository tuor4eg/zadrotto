import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { jobRuns, mediaItems, titleParts, providerPartSnapshotLinks } from "@/db/schema";
import type { SnapshotJobGuard } from "./provider-snapshots";
import { withSnapshotJobGuard, attachPartProviderSnapshot, lockProviderSnapshotReferences } from "./provider-snapshots";
import { describeMusicBrainzReleaseSource, MUSICBRAINZ_RELEASE_RAW_VERSION, type MusicBrainzTrack } from "@/lib/providers/musicbrainz-adapter";
import { snapshotHash, type SnapshotReference } from "@/lib/providers/snapshot-values";
import { normalizeMusicBrainzTracklist, type TracklistCheckpoint, type TracklistPayload } from "@/lib/providers/musicbrainz-tracklist";
import { musicBrainzReleaseAuthors, type MusicBrainzWorkCredit } from "@/lib/providers/musicbrainz-work-authors";
import { syncMusicBrainzWorkCreators } from "./musicbrainz-work-creators";

export type TracklistTarget = { mediaItemId: number; partId: number; artistMbid: string; releaseMbid: string; attempts: number };
const WORK = sql`md.facts @> '{"musicBrainzWork":true}'::jsonb`;
const CONFIRMED = sql`EXISTS (SELECT 1 FROM musicbrainz_work_releases wr
  WHERE wr.media_item_id=p.media_item_id AND wr.release_group_mbid::text=p.external_id AND NOT wr.excluded)`;
const AUTHOR_VERSION = sql.raw(`'${MUSICBRAINZ_RELEASE_RAW_VERSION}'::jsonb`);
const MISSING_TRACKLIST = sql`jsonb_typeof(p.facts->'tracklist') IS DISTINCT FROM 'array'`;
const STALE_AUTHORS = sql`p.facts ? 'musicBrainzAuthorVersion' AND (
  p.facts->'musicBrainzAuthorVersion' IS DISTINCT FROM ${AUTHOR_VERSION}
  OR p.facts->>'tracklistReleaseMbid' IS DISTINCT FROM lower(p.facts->>'releaseMbid')
)`;
// Keep the part-only predicates together to match the partial pending index.
const PENDING = sql`p.type='album' AND p.source_provider='musicbrainz'
  AND ((${MISSING_TRACKLIST}) OR (${STALE_AUTHORS}))
  AND ((${MISSING_TRACKLIST}) OR (${WORK}))
  AND (NOT (${WORK}) OR ${CONFIRMED})`;
/** One parent lock makes selection/marking fair across concurrent collector runs. */
export async function claimMusicBrainzTracklist(guard: SnapshotJobGuard, signal: AbortSignal, deadlineAt?: number): Promise<TracklistTarget | null> {
  return withSnapshotJobGuard(guard, async tx => {
    signal.throwIfAborted();
    if (deadlineAt) {
      const ms = Math.max(1, deadlineAt - Date.now());
      await tx.execute(sql`select set_config('statement_timeout',${String(ms)},true), set_config('lock_timeout',${String(Math.min(ms, 5000))},true)`);
    }
    const [parent] = await tx.execute<{ id: number; artist_mbid: string }>(sql`
      SELECT m.id, md.source_external_id AS artist_mbid FROM media_items m
      JOIN media_item_metadata md ON md.media_item_id=m.id
      WHERE m.media_type='music' AND m.publication_status='published' AND NOT m.metadata_search_disabled
        AND md.source_provider='musicbrainz' AND md.source_external_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        AND EXISTS(SELECT 1 FROM title_parts p WHERE p.media_item_id=m.id AND ${PENDING}
          AND p.facts->>'releaseMbid' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          AND (coalesce(p.facts->'tracklistError'->>'releaseMbid',lower(p.facts->>'releaseMbid')) <> lower(p.facts->>'releaseMbid') OR coalesce(p.facts->'tracklistError'->>'nextRetryAt','') <= to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
      ORDER BY coalesce(md.facts->>'musicbrainzTracklistLastAttemptAt',''),m.id
      LIMIT 1 FOR UPDATE OF m,md SKIP LOCKED`);
    if (!parent) return null;
    await tx.execute(sql`UPDATE media_item_metadata SET facts=coalesce(facts,'{}'::jsonb)||jsonb_build_object('musicbrainzTracklistLastAttemptAt',to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) WHERE media_item_id=${parent.id}`);
    const [part] = await tx.execute<{ id: number; release_mbid: string; attempts: number }>(sql`
      SELECT p.id,p.facts->>'releaseMbid' AS release_mbid,
        CASE WHEN coalesce(p.facts->'tracklistError'->>'releaseMbid',lower(p.facts->>'releaseMbid')) = lower(p.facts->>'releaseMbid') AND p.facts->'tracklistError'->>'attempts' ~ '^[0-9]{1,6}$' THEN (p.facts->'tracklistError'->>'attempts')::int ELSE 0 END AS attempts
      FROM title_parts p JOIN media_item_metadata md ON md.media_item_id=p.media_item_id
      WHERE p.media_item_id=${parent.id} AND ${PENDING}
        AND p.facts->>'releaseMbid' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        AND (coalesce(p.facts->'tracklistError'->>'releaseMbid',lower(p.facts->>'releaseMbid')) <> lower(p.facts->>'releaseMbid') OR coalesce(p.facts->'tracklistError'->>'nextRetryAt','') <= to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      ORDER BY p.id LIMIT 1`);
    signal.throwIfAborted();
    return part ? { mediaItemId: parent.id, artistMbid: parent.artist_mbid, partId: part.id, releaseMbid: part.release_mbid.toLowerCase(), attempts: part.attempts } : null;
  });
}
export async function saveTracklistProgress(guard: SnapshotJobGuard, limit: number, checkpoint: TracklistCheckpoint, budgets: Pick<TracklistPayload, "maxAlbums" | "maxRuntimeSeconds"> = { maxAlbums: 100, maxRuntimeSeconds: 120 }) {
  await withSnapshotJobGuard(guard, async tx => { await tx.update(jobRuns).set({ payload: { limit, ...budgets, checkpoint }, updatedAt: new Date() }).where(eq(jobRuns.id, guard.runId)); });
}
export async function readTracklistProgress(guard: SnapshotJobGuard): Promise<TracklistCheckpoint | null> {
  return withSnapshotJobGuard(guard, async tx => {
    const [run] = await tx.select({ payload: jobRuns.payload }).from(jobRuns).where(eq(jobRuns.id, guard.runId));
    return (run?.payload?.checkpoint as TracklistCheckpoint | undefined) ?? null;
  });
}
/** Fan-out uses the release index, locks parents in order, and never does HTTP in a transaction. */
export async function applyMusicBrainzTracklist(input: { releaseMbid: string; ref?: SnapshotReference; tracks?: MusicBrainzTrack[];
  error?: { code: string; at: string; attempts: number; nextRetryAt: string }; guard: SnapshotJobGuard; signal: AbortSignal;
  limit: number; checkpoint: TracklistCheckpoint; origin?: TracklistTarget;
  budget?: { maxAlbums: number; maxRuntimeSeconds: number; deadlineAt: number } }) {
  if ((!input.ref && !input.error) || (input.ref && input.error)) throw new Error("INVALID_TRACKLIST_SNAPSHOT");
  let applied = 0;
  for (;;) {
    input.signal.throwIfAborted();
    const remaining = input.budget ? input.budget.maxAlbums - (input.checkpoint.albumsProcessed ?? 0) - applied : Number.MAX_SAFE_INTEGER;
    if (remaining <= 0) return applied;
    const count = await withSnapshotJobGuard(input.guard, async tx => {
      if (input.budget) {
        const ms = Math.max(1, input.budget.deadlineAt - Date.now());
        if (ms <= 1) throw new Error("TRACKLIST_TIME_BUDGET");
        await tx.execute(sql`select set_config('statement_timeout',${String(ms)},true), set_config('lock_timeout',${String(Math.min(ms, 5000))},true)`);
      }
      const parents = await tx.execute<{ id: number; artist_mbid: string }>(sql`
        SELECT DISTINCT p.media_item_id AS id, md.source_external_id AS artist_mbid FROM title_parts p
        JOIN media_items m ON m.id=p.media_item_id JOIN media_item_metadata md ON md.media_item_id=m.id
        WHERE ${PENDING} AND lower(p.facts->>'releaseMbid')=${input.releaseMbid}
          AND m.media_type='music' AND m.publication_status='published' AND NOT m.metadata_search_disabled AND md.source_provider='musicbrainz' AND md.source_external_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          ${input.origin ? sql`AND (p.media_item_id<>${input.origin.mediaItemId} OR md.source_external_id=${input.origin.artistMbid})` : sql``}
          ${input.error ? sql`AND (p.facts->'tracklistError'->>'at') IS DISTINCT FROM ${input.error.at}` : sql``}
        ORDER BY p.media_item_id LIMIT ${Math.min(50, remaining)}`);
      if (!parents.length) return 0;
      let tracks = input.tracks;
      let authors: MusicBrainzWorkCredit[] = [];
      if (input.ref) {
        const [snapshot] = await lockProviderSnapshotReferences(tx, [input.ref]);
        const descriptor = describeMusicBrainzReleaseSource(input.releaseMbid);
        if (snapshot.providerCode !== descriptor.providerCode || snapshot.resourceType !== descriptor.resourceType || snapshot.externalId !== descriptor.externalId || snapshot.apiMethod !== descriptor.apiMethod || snapshot.requestKey !== snapshotHash(descriptor.requestParams)) throw new Error("INVALID_TRACKLIST_SNAPSHOT");
        tracks = normalizeMusicBrainzTracklist(snapshot.payload, input.releaseMbid);
        authors = musicBrainzReleaseAuthors(snapshot.payload);
      }
      let changed = 0;
      for (const parent of parents) {
        if (changed >= remaining) break;
        input.signal.throwIfAborted();
        const [owner] = await tx.select({ id: mediaItems.id }).from(mediaItems).where(eq(mediaItems.id, parent.id)).for("update");
        if (!owner) continue;
        const parts = await tx.execute<{ id: number; shared_release: boolean; work: boolean }>(sql`
          SELECT p.id, (${WORK}) AS work, EXISTS (
            SELECT 1 FROM title_parts other WHERE other.media_item_id=p.media_item_id
              AND other.type='album' AND other.source_provider='musicbrainz'
              AND lower(other.facts->>'releaseMbid')=${input.releaseMbid} AND other.id<>p.id
          ) AS shared_release FROM title_parts p JOIN media_items m ON m.id=p.media_item_id
          JOIN media_item_metadata md ON md.media_item_id=m.id
          WHERE p.media_item_id=${parent.id} AND ${PENDING} AND lower(p.facts->>'releaseMbid')=${input.releaseMbid}
            AND m.media_type='music' AND m.publication_status='published' AND NOT m.metadata_search_disabled AND md.source_provider='musicbrainz' AND md.source_external_id=${parent.artist_mbid}
            ${input.error ? sql`AND (p.facts->'tracklistError'->>'at') IS DISTINCT FROM ${input.error.at}` : sql``}
          ORDER BY p.id LIMIT ${Math.min(1000, remaining - changed)} FOR UPDATE OF p`);
        if (input.ref && parts.length) {
            await attachPartProviderSnapshot(tx, parent.id, input.ref);
            await tx.update(providerPartSnapshotLinks).set({ partId: parts.length === 1 && !parts[0].shared_release ? parts[0].id : null }).where(and(eq(providerPartSnapshotLinks.mediaItemId, parent.id), eq(providerPartSnapshotLinks.snapshotId, input.ref.id)));
        }
        for (const part of parts) {
          input.signal.throwIfAborted();
          const patch = input.error ? { tracklistError: { ...input.error, releaseMbid: input.releaseMbid } } : { tracklist: tracks!, tracklistReleaseMbid: input.releaseMbid, tracklistLoadedAt: new Date().toISOString(), ...(part.work ? {
            musicBrainzAuthorVersion: MUSICBRAINZ_RELEASE_RAW_VERSION, musicBrainzAuthorCredits: authors,
          } : {}) };
          await tx.update(titleParts).set({ facts: input.error ? sql`${titleParts.facts} || ${JSON.stringify(patch)}::jsonb` : sql`(${titleParts.facts} - 'tracklistError') || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() }).where(eq(titleParts.id, part.id));
          changed++;
        }
        if (!input.error && parts.some(part => part.work)) {
          if (!input.ref) throw new Error("INVALID_TRACKLIST_SNAPSHOT");
          await syncMusicBrainzWorkCreators(tx, parent.id, parent.artist_mbid);
        }
      }
      await tx.update(jobRuns).set({ payload: { limit: input.limit, ...(input.budget ? { maxAlbums: input.budget.maxAlbums, maxRuntimeSeconds: input.budget.maxRuntimeSeconds } : {}), checkpoint: { ...input.checkpoint, ...(input.budget ? { albumsProcessed: (input.checkpoint.albumsProcessed ?? 0) + applied + changed } : {}) } }, updatedAt: new Date() }).where(eq(jobRuns.id, input.guard.runId));
      input.signal.throwIfAborted();
      return changed;
    });
    applied += count;
    if (!count) return applied;
  }
}

export type SharedTracklistError = { code: string; at: string; attempts: number; nextRetryAt: string };
/** A newly added shared album must inherit an existing release backoff, not reset it. */
export async function getSharedMusicBrainzTracklistError(releaseMbid: string): Promise<SharedTracklistError | null> {
  const rows = await db.execute<{ error: unknown }>(sql`
    SELECT p.facts->'tracklistError' AS error FROM title_parts p
    JOIN media_item_metadata md ON md.media_item_id=p.media_item_id
    WHERE ${PENDING} AND lower(p.facts->>'releaseMbid')=${releaseMbid}
      AND coalesce(p.facts->'tracklistError'->>'releaseMbid',lower(p.facts->>'releaseMbid'))=${releaseMbid}
    ORDER BY p.facts->'tracklistError'->>'nextRetryAt' DESC NULLS LAST LIMIT 1`);
  const error = rows[0]?.error as SharedTracklistError | undefined;
  return error && /^(http-(\d{3}|timeout|network|response-too-large)|invalid-release-response)$/.test(error.code)
    && Number.isSafeInteger(error.attempts) && error.attempts > 0 && Number.isFinite(Date.parse(error.at)) && Number.isFinite(Date.parse(error.nextRetryAt)) ? error : null;
}
