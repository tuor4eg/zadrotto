import { and, asc, eq, gt, lte, sql } from "drizzle-orm";
import { contributions, jobRuns, mediaItemMetadata, mediaItems, providerPartSnapshotLinks, providerSnapshots, ratings, titleParts } from "@/db/schema";
import { lockSnapshotEntity } from "@/lib/providers/entities";
import { musicBrainzCleanupDecision, type DiscographyCleanupPayload } from "@/lib/providers/musicbrainz-discography-cleanup-model";
import { withSnapshotJobGuard, type SnapshotJobGuard } from "./provider-snapshots";

const artistOnly = sql`not coalesce((select md.facts @> '{"musicBrainzWork":true}'::jsonb from ${mediaItemMetadata} md where md.media_item_id = ${mediaItems.id}), false)`;
const candidate = and(artistOnly, eq(titleParts.sourceProvider, "musicbrainz"), eq(titleParts.type, "album"), eq(mediaItems.mediaType, "music"));
/** PK keyset bounds all work; existing part/media, snapshot identity and user-content indexes cover point reads. */
export async function cleanupMusicBrainzDiscography(payload: DiscographyCleanupPayload, guard: SnapshotJobGuard, signal: AbortSignal) {
  return withSnapshotJobGuard(guard, async tx => {
    signal.throwIfAborted();
    const [upper] = payload.checkpoint ? [] : await tx.select({ id: sql<number>`coalesce(max(${titleParts.id}),0)::int` }).from(titleParts);
    const cp = { ...(payload.checkpoint ?? { afterId: 0, throughId: upper.id, processed: 0, removed: 0, skippedUnknown: 0, skippedProtected: 0 }) };
    const rows = await tx.select({ id: titleParts.id, mediaItemId: titleParts.mediaItemId }).from(titleParts).innerJoin(mediaItems, eq(mediaItems.id, titleParts.mediaItemId))
      .where(and(candidate, gt(titleParts.id, cp.afterId), lte(titleParts.id, cp.throughId))).orderBy(asc(titleParts.id)).limit(payload.batchSize + 1);
    const selected = rows.slice(0, payload.batchSize);
    for (const row of [...selected].sort((a, b) => a.mediaItemId - b.mediaItemId || a.id - b.id)) {
      signal.throwIfAborted();
      await lockSnapshotEntity(tx, { entityType: "media-item", entityId: String(row.mediaItemId) }, { kind: "system" });
      const [part] = await tx.select().from(titleParts).where(and(eq(titleParts.id, row.id), eq(titleParts.mediaItemId, row.mediaItemId))).for("update");
      const [owner] = await tx.select({ mediaType: mediaItems.mediaType }).from(mediaItems).where(and(eq(mediaItems.id, row.mediaItemId), artistOnly));
      cp.processed++;
      if (owner?.mediaType !== "music" || !part || part.sourceProvider !== "musicbrainz" || part.type !== "album" || !part.externalId) { cp.skippedUnknown++; continue; }
      const [raw] = await tx.select({ payload: providerSnapshots.payload }).from(providerSnapshots)
        .where(and(eq(providerSnapshots.providerCode, "musicbrainz"), eq(providerSnapshots.resourceType, "release-group"), eq(providerSnapshots.apiMethod, "sql.release-group.details"), eq(providerSnapshots.externalId, part.externalId)))
        .orderBy(sql`${providerSnapshots.fetchedAt} desc`, sql`${providerSnapshots.id} desc`).limit(1).for("share");
      const decision = musicBrainzCleanupDecision(raw?.payload, part.externalId);
      if (decision === "unknown") { cp.skippedUnknown++; continue; }
      if (decision === "keep") continue;
      const [rating] = await tx.select({ id: ratings.id }).from(ratings).where(and(eq(ratings.mediaItemId, row.mediaItemId), eq(ratings.partId, row.id))).limit(1);
      const [review] = await tx.select({ id: contributions.id }).from(contributions).where(and(eq(contributions.primaryMediaItemId, row.mediaItemId), eq(contributions.partId, row.id))).limit(1);
      if (rating || review) { cp.skippedProtected++; continue; }
      // Remove bound links, then unbound release evidence only when no remaining part uses it.
      // Never delete shared RAW snapshots; parent and part locks fence attachment and new FK references.
      await tx.delete(providerPartSnapshotLinks).where(and(eq(providerPartSnapshotLinks.mediaItemId, row.mediaItemId), eq(providerPartSnapshotLinks.partId, row.id)));
      await tx.delete(titleParts).where(eq(titleParts.id, row.id));
      await tx.delete(providerPartSnapshotLinks).where(and(eq(providerPartSnapshotLinks.mediaItemId, row.mediaItemId), sql`${providerPartSnapshotLinks.partId} is null`,
        sql`${providerPartSnapshotLinks.snapshotId} in (
          select s.id from ${providerSnapshots} s
          where s.provider_code = 'musicbrainz' and s.resource_type = 'release' and s.api_method = 'http.release.lookup'
          and s.external_id = ${typeof part.facts?.releaseMbid === "string" ? part.facts.releaseMbid : ""}
          and not exists (select 1 from ${titleParts} remaining where remaining.media_item_id = ${row.mediaItemId}
            and remaining.facts->>'releaseMbid' = s.external_id)
        )`));
      cp.removed++;
    }
    cp.afterId = selected.at(-1)?.id ?? cp.throughId;
    const complete = rows.length <= payload.batchSize;
    if (complete) cp.afterId = cp.throughId;
    await tx.update(jobRuns).set({ payload: { ...payload, checkpoint: cp }, updatedAt: new Date() }).where(eq(jobRuns.id, guard.runId));
    signal.throwIfAborted();
    return { complete, checkpoint: cp };
  });
}
