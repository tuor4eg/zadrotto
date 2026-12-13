import { eq, sql } from "drizzle-orm";
import { jobRuns } from "@/db/schema";
import { withSnapshotJobGuard, type SnapshotJobGuard } from "./provider-snapshots";
import type { MetadataBackfillCheckpoint } from "@/lib/media/metadata-backfill-progress";

export async function saveMetadataBackfillCheckpoint(guard: SnapshotJobGuard, checkpoint: MetadataBackfillCheckpoint) {
  await withSnapshotJobGuard(guard, async tx => {
    await tx.update(jobRuns).set({
      payload: sql`${jobRuns.payload} || ${JSON.stringify({ backfillCheckpoint: checkpoint })}::jsonb`,
      updatedAt: new Date(),
    }).where(eq(jobRuns.id, guard.runId));
  });
}
