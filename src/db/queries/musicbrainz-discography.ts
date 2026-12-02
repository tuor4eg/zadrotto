import { and, asc, eq, gt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import type { DbTransaction } from "@/db/transaction";
import { jobRuns, mediaItemMetadata, mediaItems } from "@/db/schema";
import { MUSICBRAINZ_DISCOGRAPHY_JOB } from "@/lib/providers/musicbrainz-discography-model";
import { validateMusicBrainzId } from "@/lib/providers/musicbrainz-adapter";
import { createJobRun } from "./jobs";

/** Parent-first locking matches metadata application and deletion. */
export async function enqueueMusicBrainzDiscography(tx: DbTransaction, mediaItemId: number, artistId: string) {
  const artistMbid = validateMusicBrainzId(artistId);
  const [owner] = await tx.select({ id: mediaItems.id }).from(mediaItems).where(eq(mediaItems.id, mediaItemId)).for("update");
  if (!owner) return false;
  const [source] = await tx.select({ provider: mediaItemMetadata.sourceProvider, id: mediaItemMetadata.sourceExternalId, facts: mediaItemMetadata.facts })
    .from(mediaItemMetadata).where(eq(mediaItemMetadata.mediaItemId, mediaItemId));
  if (source?.provider !== "musicbrainz" || source.id !== artistMbid || source.facts.musicBrainzWork === true) return false;
  const [active] = await tx.select({ id: jobRuns.id }).from(jobRuns).where(and(
    sql`${jobRuns.type} = ${MUSICBRAINZ_DISCOGRAPHY_JOB} and ${jobRuns.status} in ('queued','running')`,
    sql`${jobRuns.payload}->>'mediaItemId' = ${String(mediaItemId)}`,
    sql`${jobRuns.payload}->>'artistMbid' = ${artistMbid}`,
  )).limit(1);
  if (active) return false;
  await createJobRun({ type: MUSICBRAINZ_DISCOGRAPHY_JOB, payload: { mediaItemId, artistMbid }, source: "event",
    maxAttempts: 3, timeoutSeconds: 300, retryBaseSeconds: 60, retryMaxSeconds: 3600 }, new Date(), tx);
  return true;
}
export async function getMusicBrainzDiscographySource(mediaItemId: number) {
  const [row] = await db.select({ mediaType: mediaItems.mediaType, provider: mediaItemMetadata.sourceProvider, artistMbid: mediaItemMetadata.sourceExternalId })
    .from(mediaItems).innerJoin(mediaItemMetadata, eq(mediaItems.id, mediaItemMetadata.mediaItemId)).where(and(eq(mediaItems.id, mediaItemId), artistOnly));
  return row;
}
const artistOnly = sql`not (${mediaItemMetadata.facts} @> '{"musicBrainzWork":true}'::jsonb)`;
const eligible = and(artistOnly, eq(mediaItems.mediaType, "music"), eq(mediaItemMetadata.sourceProvider, "musicbrainz"), sql`${mediaItemMetadata.sourceExternalId} ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'`);
export async function musicBrainzDiscographyUpperId() {
  const [row] = await db.select({ id: sql<number>`coalesce(max(${mediaItems.id}),0)::int` }).from(mediaItems)
    .innerJoin(mediaItemMetadata, eq(mediaItems.id, mediaItemMetadata.mediaItemId)).where(eligible);
  return row.id;
}
export function musicBrainzDiscographyBatch(input: { afterId: number; throughId: number; batchSize: number }) {
  return db.select({ id: mediaItems.id, artistMbid: mediaItemMetadata.sourceExternalId }).from(mediaItems)
    .innerJoin(mediaItemMetadata, eq(mediaItems.id, mediaItemMetadata.mediaItemId))
    .where(and(eligible, gt(mediaItems.id, input.afterId), lte(mediaItems.id, input.throughId)))
    .orderBy(asc(mediaItems.id)).limit(input.batchSize + 1);
}
