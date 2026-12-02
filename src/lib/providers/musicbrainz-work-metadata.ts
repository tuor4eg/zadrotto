import "server-only";
import { eq, sql } from "drizzle-orm";
import { mediaItemMetadata, mediaItems, type titleParts } from "@/db/schema";
import type { DbTransaction } from "@/db/transaction";
import { lockGenreRequestsForMetadata, syncGenreRequestOccurrences } from "@/db/queries/genre-requests";
import { resolveProviderGenres, syncMediaItemProviderGenres } from "@/db/queries/media-item-genres";
import { syncMusicBrainzWorkCreators } from "@/db/queries/musicbrainz-work-creators";
import { attachProviderSnapshots } from "@/db/queries/provider-snapshots";
import type { MusicBrainzAlbum } from "./musicbrainz-adapter";
import { extractExternalGenres } from "@/lib/media/genres";

export async function applyMusicBrainzWorkMetadata(
  tx: DbTransaction,
  mediaItemId: number,
  anchorMbid: string,
  previousFacts: Record<string, unknown>,
  albums: { mbid: string; raw: MusicBrainzAlbum; snapshot: { id: number; payloadHash: string } }[],
  parts: (typeof titleParts.$inferSelect)[],
) {
  const rawByMbid = new Map(albums.map(album => [album.mbid, album.raw]));
  const genres = new Map<string, { id: string; name: string }>();
  for (const part of parts) {
    const raw = rawByMbid.get(part.externalId!);
    const partGenres = raw?.genres ?? (Array.isArray(part.facts.genres) ? part.facts.genres : []);
    for (const genre of partGenres) {
      if (typeof genre.name === "string" && typeof genre.id === "string") genres.set(genre.id, { id: genre.id, name: genre.name });
    }
  }
  const genreReferences = [...genres.values()];
  const facts = { ...previousFacts, genres: genreReferences.map(genre => genre.name), genreReferences, musicBrainzWork: true };
  const input = { mediaItemId, provider: "musicbrainz", mediaType: "music", facts };
  await lockGenreRequestsForMetadata(tx, input);
  const resolved = await resolveProviderGenres(input, tx);
  await syncMediaItemProviderGenres(tx, { ...input, genres: resolved.genres });
  await syncGenreRequestOccurrences(tx, { ...input, externalGenres: extractExternalGenres(facts) });
  await syncMusicBrainzWorkCreators(tx, mediaItemId, anchorMbid);
  const anchor = albums.find(album => album.mbid === anchorMbid);
  if (anchor) await attachProviderSnapshots(tx, { entityType: "media-item", entityId: String(mediaItemId) }, [
    { ...anchor.snapshot, purpose: "primary" },
  ], { kind: "system" });
  await tx.update(mediaItemMetadata).set({
    facts: sql`${mediaItemMetadata.facts} || ${JSON.stringify(facts)}::jsonb`,
    ...(anchor ? { fetchedAt: new Date() } : {}),
    updatedAt: new Date(),
  }).where(eq(mediaItemMetadata.mediaItemId, mediaItemId));
  await tx.update(mediaItems).set({ metadataIssueCode: null }).where(eq(mediaItems.id, mediaItemId));
}
