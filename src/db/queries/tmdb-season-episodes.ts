import { and, eq, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db/transaction";
import { jobRuns, mediaItems, mediaItemMetadata, titleParts, providerPartSnapshotLinks } from "@/db/schema";
import { attachPartProviderSnapshot, lockProviderSnapshotReferences, withSnapshotJobGuard, type SnapshotJobGuard } from "./provider-snapshots";
import { describeTmdbSeasonSource, normalizeTmdbSeasonEpisodes, type SeasonIdentity, type SeasonEpisodesError, type SeasonEpisodesPayload, type SeasonEpisodesCheckpoint } from "@/lib/providers/tmdb-season-episodes";
import { snapshotHash, type SnapshotReference } from "@/lib/providers/snapshot-values";

export type SeasonEpisodesTarget = SeasonIdentity & { mediaItemId: number; mediaTitle: string; partId: number; completed: boolean; attempts: number; loadedAt: string | null };
const NOW = sql`to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const IDENTITY = sql`jsonb_build_object('seriesId',md.source_external_id,'seasonId',p.external_id,'seasonNumber',p.number)`;
const UNFILLED = sql`(jsonb_typeof(p.facts->'episodes') IS DISTINCT FROM 'array' OR p.facts->'episodesSource' IS DISTINCT FROM ${IDENTITY})`;
const PRIMARY_RAW = sql`(SELECT s.payload FROM provider_snapshot_links l JOIN provider_snapshots s ON s.id=l.snapshot_id
  WHERE l.entity_type='media-item' AND l.entity_id=m.id::text AND l.purpose='primary'
    AND s.provider_code='tmdb' AND s.resource_type='tv' AND s.api_method='tv.details' AND s.external_id=md.source_external_id
  ORDER BY s.fetched_at DESC,s.id DESC LIMIT 1)`;
const COMPLETED = sql`coalesce(${PRIMARY_RAW}->>'status' IN ('Ended','Canceled'),false)`;
// Compare textual season numbers: malformed RAW must not trigger casts or extra HTTP.
// The last aired episode identifies the current season even when a future season is announced.
const CURRENT_ONGOING = sql`EXISTS(SELECT 1 FROM (SELECT ${PRIMARY_RAW} AS payload) current_series
  WHERE payload->>'status'='Returning Series'
    AND payload->'last_episode_to_air'->>'season_number'=p.number::text)`;
const ELIGIBLE = sql`m.media_type='series' AND m.publication_status='published' AND NOT m.metadata_search_disabled
  AND EXISTS(SELECT 1 FROM provider_settings ps WHERE ps.media_type='series' AND ps.provider_code='tmdb' AND ps.enabled)
  AND md.source_provider='tmdb' AND md.source_external_id ~ '^[1-9][0-9]{0,14}$'
  AND p.type='season' AND p.source_provider='tmdb' AND p.number>0 AND p.external_id ~ '^[1-9][0-9]{0,14}$'`;
function due(refresh: boolean) {
  return sql`${ELIGIBLE} AND ${refresh ? sql`NOT ${UNFILLED} AND ${CURRENT_ONGOING}
    AND coalesce(p.facts->>'episodesLoadedAt','') <= to_char(statement_timestamp() AT TIME ZONE 'UTC' - interval '1 day','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')` : UNFILLED}
    AND (p.facts->'episodesError'->'source' IS DISTINCT FROM ${IDENTITY} OR coalesce(p.facts->'episodesError'->>'nextRetryAt','')<=${NOW})`;
}
export function buildTmdbSeasonClaimQuery(refresh: boolean) {
  return sql`SELECT m.id FROM media_item_metadata md JOIN media_items m ON m.id=md.media_item_id
    WHERE md.source_provider='tmdb' AND m.media_type='series' AND m.publication_status='published' AND NOT m.metadata_search_disabled
      AND EXISTS(SELECT 1 FROM title_parts p WHERE p.media_item_id=m.id AND ${due(refresh)})
    ORDER BY coalesce(md.facts->>'tmdbSeasonEpisodesLastAttemptAt',''),md.media_item_id
    LIMIT 1 FOR UPDATE OF m,md SKIP LOCKED`;
}
async function timeouts(tx: DbTransaction, signal: AbortSignal, deadlineAt: number) {
  signal.throwIfAborted();
  const ms = deadlineAt - Date.now();
  if (ms <= 0) throw new DOMException("Season budget exhausted", "TimeoutError");
  await tx.execute(sql`select set_config('statement_timeout',${String(ms)},true),set_config('lock_timeout',${String(Math.min(ms, 5000))},true)`);
}
/** Two indexed classes ensure first fills precede refreshes; a parent turn rotates series. */
export async function claimTmdbSeasonEpisodes(guard: SnapshotJobGuard, signal: AbortSignal, deadlineAt: number): Promise<SeasonEpisodesTarget | null> {
  return withSnapshotJobGuard(guard, async tx => {
    await timeouts(tx, signal, deadlineAt);
    for (const refresh of [false, true]) {
      const [parent] = await tx.execute<{ id: number }>(buildTmdbSeasonClaimQuery(refresh));
      if (!parent) continue;
      const [part] = await tx.execute<{ id: number; media_title: string; series_id: string; season_id: string; number: number; completed: boolean; attempts: number; loaded_at: string | null }>(sql`
        SELECT p.id,m.title AS media_title,md.source_external_id AS series_id,p.external_id AS season_id,p.number,${COMPLETED} AS completed,p.facts->>'episodesLoadedAt' AS loaded_at,
          CASE WHEN p.facts->'episodesError'->'source'=${IDENTITY} AND p.facts->'episodesError'->>'attempts' ~ '^[0-9]{1,6}$' THEN (p.facts->'episodesError'->>'attempts')::int ELSE 0 END AS attempts
        FROM title_parts p JOIN media_items m ON m.id=p.media_item_id JOIN media_item_metadata md ON md.media_item_id=m.id
        WHERE m.id=${parent.id} AND ${due(refresh)} ORDER BY coalesce(p.facts->>'episodesLoadedAt',''),p.number,p.id LIMIT 1 FOR UPDATE OF p`);
      if (!part) continue;
      await tx.update(mediaItemMetadata).set({ facts: sql`${mediaItemMetadata.facts} || jsonb_build_object('tmdbSeasonEpisodesLastAttemptAt',${NOW})` }).where(eq(mediaItemMetadata.mediaItemId, parent.id));
      signal.throwIfAborted();
      return { mediaItemId: parent.id, mediaTitle: part.media_title, partId: part.id, seriesId: part.series_id, seasonId: part.season_id, seasonNumber: part.number, completed: part.completed, attempts: part.attempts, loadedAt: part.loaded_at };
    }
    return null;
  });
}
export async function saveSeasonEpisodesProgress(guard: SnapshotJobGuard, payload: SeasonEpisodesPayload, checkpoint: SeasonEpisodesCheckpoint) {
  await withSnapshotJobGuard(guard, async tx => {
    await tx.update(jobRuns).set({ payload: { ...payload, checkpoint }, updatedAt: new Date() }).where(eq(jobRuns.id, guard.runId));
  });
}
/** Rechecks identity and the observed revision under the parent lock. No HTTP inside. */
export async function applyTmdbSeasonEpisodes(input: { target: SeasonEpisodesTarget; ref?: SnapshotReference; error?: SeasonEpisodesError;
  guard: SnapshotJobGuard; signal: AbortSignal; deadlineAt: number; payload: SeasonEpisodesPayload; checkpoint: SeasonEpisodesCheckpoint }) {
  if (Boolean(input.ref) === Boolean(input.error)) throw new Error("INVALID_SEASON_SNAPSHOT");
  return withSnapshotJobGuard(input.guard, async tx => {
    await timeouts(tx, input.signal, input.deadlineAt);
    const [parent] = await tx.select({ id: mediaItems.id }).from(mediaItems).where(eq(mediaItems.id, input.target.mediaItemId)).for("update");
    let changed = false;
    if (parent) {
      const [current] = await tx.execute<{ facts: Record<string, unknown> }>(sql`SELECT p.facts FROM title_parts p
        JOIN media_items m ON m.id=p.media_item_id JOIN media_item_metadata md ON md.media_item_id=m.id
        WHERE p.id=${input.target.partId} AND m.id=${input.target.mediaItemId} AND ${ELIGIBLE}
          AND md.source_external_id=${input.target.seriesId} AND p.external_id=${input.target.seasonId} AND p.number=${input.target.seasonNumber}
          AND (p.facts->>'episodesLoadedAt') IS NOT DISTINCT FROM ${input.target.loadedAt}
        FOR UPDATE OF p,md`);
      if (current) {
        let patch: Record<string, unknown>;
        if (input.ref) {
          const [snapshot] = await lockProviderSnapshotReferences(tx, [input.ref]);
          const descriptor = describeTmdbSeasonSource(input.target);
          if (snapshot.providerCode !== descriptor.providerCode || snapshot.resourceType !== descriptor.resourceType || snapshot.externalId !== descriptor.externalId || snapshot.apiMethod !== descriptor.apiMethod || snapshot.requestKey !== snapshotHash(descriptor.requestParams)) throw new Error("INVALID_SEASON_SNAPSHOT");
          const episodes = normalizeTmdbSeasonEpisodes(snapshot.payload, input.target);
          patch = { episodes, episodesSource: { seriesId: input.target.seriesId, seasonId: input.target.seasonId, seasonNumber: input.target.seasonNumber }, episodesLoadedAt: snapshot.fetchedAt.toISOString() };
          await attachPartProviderSnapshot(tx, parent.id, input.ref);
          await tx.update(providerPartSnapshotLinks).set({ partId: input.target.partId }).where(and(eq(providerPartSnapshotLinks.mediaItemId, parent.id), eq(providerPartSnapshotLinks.snapshotId, input.ref.id)));
        } else patch = { episodesError: input.error! };
        await tx.update(titleParts).set({ facts: input.ref ? sql`(${titleParts.facts} - 'episodesError') || ${JSON.stringify(patch)}::jsonb` : sql`${titleParts.facts} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() }).where(eq(titleParts.id, input.target.partId));
        changed = true;
      }
    }
    await tx.update(jobRuns).set({ payload: { ...input.payload, checkpoint: input.checkpoint }, updatedAt: new Date() }).where(eq(jobRuns.id, input.guard.runId));
    input.signal.throwIfAborted();
    return changed;
  });
}
