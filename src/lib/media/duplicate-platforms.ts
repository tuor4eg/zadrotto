import { eq } from "drizzle-orm";
import { db } from "@/db";
import { mediaItemPlatforms } from "@/db/schema";
import { resolveProviderPlatforms } from "@/db/queries/media-item-platforms";
import { prepareGameSnapshotReferences } from "@/lib/providers/game-service";
import { resolveMediaMetadataFormMutation } from "@/lib/media/metadata-form-mutation";

/** Resolve platforms from verified metadata, never from client-supplied platform IDs. */
export async function resolveDuplicatePlatformIds(input: {
  mediaType: string;
  metadataCandidateToken?: string | null;
  titleSourceToken?: string | null;
  sourceChanged?: boolean;
  mediaItemId?: number;
}) {
  if (input.mediaType !== "game") return [];
  const mutation = resolveMediaMetadataFormMutation({
    expectedMediaType: input.mediaType,
    metadataCandidateToken: input.metadataCandidateToken || null,
    titleSourceToken: input.titleSourceToken || null,
    sourceChanged: input.sourceChanged ?? false,
  });
  if (mutation.type === "upsert") {
    const game = mutation.snapshotReferences && (mutation.sourceProvider === "igdb" || mutation.sourceProvider === "rawg")
      ? await prepareGameSnapshotReferences(mutation.sourceProvider, mutation.sourceExternalId, mutation.snapshotReferences)
      : null;
    const resolved = await resolveProviderPlatforms({
      facts: game ? game.projection.platformFacts : mutation.facts,
      provider: mutation.sourceProvider,
      mediaType: input.mediaType,
    });
    // Incomplete mappings cannot establish that two games have disjoint platforms.
    return resolved.unmapped.length ? [] : resolved.platforms.map((platform) => platform.id);
  }
  if (mutation.type === "keep" && input.mediaItemId) {
    const links = await db.select({ id: mediaItemPlatforms.platformId }).from(mediaItemPlatforms)
      .where(eq(mediaItemPlatforms.mediaItemId, input.mediaItemId));
    return links.map((link) => link.id);
  }
  return [];
}
