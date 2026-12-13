import { enqueueMusicBrainzDiscography } from "./musicbrainz-discography";
import { musicBrainzCreatorReferences } from "@/lib/creators/musicbrainz-members";
import { prepareMusicBrainzSnapshotReferences } from "@/lib/providers/musicbrainz-service";
import { syncMusicBrainzCreators } from "./musicbrainz-creators";
import { prepareMangaUpdatesSnapshotReferences } from "@/lib/providers/mangaupdates-service";
import { syncMangaUpdatesCreators } from "./mangaupdates-creators";
import { syncComicVineCreators } from "./comic-vine-creators";
import { syncRobloxCreator } from "./roblox-creators";
import { prepareRobloxSnapshotReferences } from "@/lib/providers/roblox-service";
import { ROBLOX_LEGACY_FACT_KEYS } from "@/lib/providers/roblox-adapter";
import { prepareComicVineSnapshotReferences } from "@/lib/providers/comic-vine-service";
import { prepareBggSnapshotReferences } from "@/lib/providers/bgg-service";
import { BGG_LEGACY_FACT_KEYS, BGG_FACT_KEYS } from "@/lib/providers/bgg-adapter";
import { prepareGameSnapshotReferences } from "@/lib/providers/game-service";
import { clearAniListCreators, syncAniListCreators } from "./anilist-creators";
import { prepareAniListSnapshotBundle } from "@/lib/providers/anilist-metadata-service";
import { ANILIST_METADATA_FACT_KEYS } from "@/lib/providers/anilist-metadata-adapter";
import { missingAniListMetadataSnapshotSql, hasPrimaryAniListCreatorSnapshotSql, repairAniListCreatorSnapshotLinksInTransaction } from "./anilist-metadata";
import { syncTmdbSeriesCreators, clearTmdbSeriesCreators } from "./tmdb-series-creators";
import { prepareTmdbSeriesSnapshotReferences } from "@/lib/providers/tmdb-series-service";
import { TMDB_SERIES_FACT_KEYS } from "@/lib/providers/tmdb-series-adapter";
import { syncTmdbDirectorCreators, syncTmdbFilmDirectors } from "./tmdb-directors";
import { syncTmdbCompanyCreators, syncTmdbFilmCompanies } from "./tmdb-companies";
import { compactBookFacts } from "@/lib/providers/book-facts";
import { TMDB_FILM_FACT_KEYS } from "@/lib/providers/tmdb-film-adapter";
import { prepareTmdbFilmSnapshotReferences } from "@/lib/providers/tmdb-film-service";
import type { DbTransaction } from "@/db/transaction";
import { getWorkingBookPublishers } from "@/db/queries/book-publisher-roster";
import { guardSnapshotJob, withSnapshotJobGuard, attachProviderSnapshots, attachPartProviderSnapshot, lockProviderSnapshotReferences, type SnapshotJobGuard } from "@/db/queries/provider-snapshots";
import { prepareBookSnapshotReferences, bookProjectionLegacyFacts, isBookSnapshotProvider } from "@/lib/providers/book-service";
import type { SnapshotReference } from "@/lib/providers/snapshot-values";
import { mediaMetadataFactsSql, bookSnapshotProviderSql } from "@/db/queries/book-metadata";
import { saveGameCompanyRoster } from "./game-companies";
import { extractGameCompanyReferences, isGameCompanyProvider } from "@/lib/creators/game-companies";
import { gameCompanyRosters } from "@/db/schema";
import { syncProviderCreators } from "@/db/queries/creator-requests"
import { entryProviderWriterCreatorsJsonSql } from "@/db/queries/creators"
import type { TitlePartProviderInput } from "@/lib/media/title-parts"
import { syncProviderTitleParts } from "@/db/queries/title-parts-sync"
import { createJobRun } from "@/db/queries/jobs"
import { and, asc, eq, getTableColumns, inArray, or, sql } from "drizzle-orm"

import { db } from "@/db"
import { mediaCarriers, mediaItemMetadata, mediaItems, titleParts } from "@/db/schema"
import type { MetadataIssueCode } from "@/lib/media/metadata-issue"
import { PUBLISHED_PUBLICATION_STATUS } from "@/lib/media/publication-status"
import { logSystemActivity } from "@/lib/activity-logs/system"
import { hasNewUnmappedGenres, mediaItemGenresJsonSql, resolveProviderGenres, syncMediaItemProviderGenres } from "@/db/queries/media-item-genres"
import { lockGenreRequestsForMetadata, syncGenreRequestOccurrences } from "@/db/queries/genre-requests"
import { extractExternalGenres } from "@/lib/media/genres"
import type { MediaItemGenre } from "@/lib/media/genres"
import { hasNewUnmappedPlatforms, mediaItemPlatformsJsonSql, resolveProviderPlatforms, syncMediaItemProviderPlatforms } from "@/db/queries/media-item-platforms"
import { lockPlatformRequestsForMetadata, syncPlatformRequestOccurrences } from "@/db/queries/platform-requests"
import { extractExternalPlatforms, type MediaItemPlatform } from "@/lib/media/platforms"

export type MediaItemMetadataFacts = Record<string, unknown>;

export type MediaItemMetadataValue = {
  mediaItemId: number;
  facts: MediaItemMetadataFacts;
  sourceProvider: string | null;
  sourceExternalId: string | null;
  sourceUrl: string | null;
  fetchedAt: Date | null;
  updatedAt: Date;
  genres: MediaItemGenre[];
  platforms: MediaItemPlatform[];
  writerCreators?: { id: number; name: string; slug: string }[];
};

export type UpsertMediaItemMetadataInput = {
  enqueueCompanyLogos?: boolean;
  snapshotReferences?: SnapshotReference[];
  jobGuard?: SnapshotJobGuard;
  expectedSource?: {provider:string|null;externalId:string|null};
  checkpoint?: Record<string,unknown>;
  parts?: TitlePartProviderInput[];
  requestProviderParts?: boolean;
  mediaItemId: number;
  facts: MediaItemMetadataFacts;
  sourceProvider?: string | null;
  sourceExternalId?: string | null;
  sourceUrl?: string | null;
  fetchedAt?: Date | null;
};

function mapMediaItemMetadata(row: typeof mediaItemMetadata.$inferSelect, genres: MediaItemGenre[], platforms: MediaItemPlatform[], writerCreators?: { id: number; name: string; slug: string }[]): MediaItemMetadataValue {
  return {
    mediaItemId: row.mediaItemId,
    facts: row.facts,
    sourceProvider: row.sourceProvider,
    sourceExternalId: row.sourceExternalId,
    sourceUrl: row.sourceUrl,
    fetchedAt: row.fetchedAt,
    updatedAt: row.updatedAt,
    genres,
    platforms,
    writerCreators,
  };
}

export async function getMediaItemMetadata(
  mediaItemId: number,
): Promise<MediaItemMetadataValue | null> {
  const [row] = await db
    .select({ mediaType: mediaItems.mediaType, metadata: {mediaItemId:mediaItemMetadata.mediaItemId,facts:mediaMetadataFactsSql(),sourceProvider:mediaItemMetadata.sourceProvider,sourceExternalId:mediaItemMetadata.sourceExternalId,sourceUrl:mediaItemMetadata.sourceUrl,fetchedAt:mediaItemMetadata.fetchedAt,createdAt:mediaItemMetadata.createdAt,updatedAt:mediaItemMetadata.updatedAt}, genres: mediaItemGenresJsonSql(mediaItemMetadata.mediaItemId), platforms: mediaItemPlatformsJsonSql(mediaItemMetadata.mediaItemId), writerCreators: entryProviderWriterCreatorsJsonSql(sql`"media_item_metadata"."media_item_id"`) })
    .from(mediaItemMetadata)
    .innerJoin(mediaItems, eq(mediaItems.id, mediaItemMetadata.mediaItemId))
    .where(eq(mediaItemMetadata.mediaItemId, mediaItemId))
    .limit(1);

  return row ? mapMediaItemMetadata({...row.metadata,facts:row.metadata.facts ?? {}}, row.genres, row.platforms, row.mediaType === "book" ? row.writerCreators : undefined) : null;
}

export async function upsertMediaItemMetadata(
  input: UpsertMediaItemMetadataInput,
  transaction?: DbTransaction,
): Promise<MediaItemMetadataValue> {
  const now = new Date();
  const provider = input.sourceProvider?.trim() || null;
  const prepared = input.snapshotReferences && provider && isBookSnapshotProvider(provider) && input.sourceExternalId
    ? await prepareBookSnapshotReferences(provider,input.sourceExternalId,input.snapshotReferences,transaction ?? db) : null;
  const work = async (tx:DbTransaction) => {
    await guardSnapshotJob(tx,input.jobGuard);
    const [item] = await tx.select({ mediaType: mediaItems.mediaType, title: mediaItems.title })
      .from(mediaItems).where(eq(mediaItems.id, input.mediaItemId)).for("update");
    if (!item) throw new Error("Media item not found");
    if (item.mediaType === "music") {
      const [source] = await tx.select({ facts: mediaItemMetadata.facts }).from(mediaItemMetadata)
        .where(eq(mediaItemMetadata.mediaItemId, input.mediaItemId));
      if (source?.facts.musicBrainzWork === true) throw new Error("PROVIDER_SOURCE_CHANGED");
    }
    const musicPrepared = input.snapshotReferences && provider === "musicbrainz" && item.mediaType === "music" && input.sourceExternalId
      ? await prepareMusicBrainzSnapshotReferences(input.sourceExternalId, input.snapshotReferences, tx) : null;
    if (input.snapshotReferences && provider === "musicbrainz" && !musicPrepared) throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    if (provider === "musicbrainz" && !musicPrepared && Object.keys(input.facts).length > 0) throw new Error("PROVIDER_SNAPSHOT_REQUIRED");
    const filmPrepared = input.snapshotReferences && provider === "tmdb" && item.mediaType === "film" && input.sourceExternalId
      ? await prepareTmdbFilmSnapshotReferences(input.sourceExternalId, input.snapshotReferences, tx) : null;
    const seriesPrepared = input.snapshotReferences && provider === "tmdb" && item.mediaType === "series" && input.sourceExternalId
      ? await prepareTmdbSeriesSnapshotReferences(input.sourceExternalId, input.snapshotReferences, tx) : null;
    const animeBundle = input.snapshotReferences && item.mediaType === "anime" && ["anilist", "jikan"].includes(provider ?? "") && input.sourceExternalId
      ? await prepareAniListSnapshotBundle(provider!, input.sourceExternalId, input.snapshotReferences, tx) : null;
    const animePrepared = animeBundle?.creators;
    const animeMetadata = animeBundle?.metadata;
    const gamePrepared = input.snapshotReferences && item.mediaType === "game" && isGameCompanyProvider(provider) && input.sourceExternalId
      ? await prepareGameSnapshotReferences(provider, input.sourceExternalId, input.snapshotReferences, tx) : null;
    if (input.snapshotReferences && isGameCompanyProvider(provider) && !gamePrepared) throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    const bggPrepared = input.snapshotReferences && item.mediaType === "boardgame" && provider === "bgg" && input.sourceExternalId
      ? await prepareBggSnapshotReferences(input.sourceExternalId,input.snapshotReferences,tx) : null;
    if (input.snapshotReferences && provider === "bgg" && !bggPrepared) throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    const mangaPrepared = input.snapshotReferences && item.mediaType === "manga" && provider === "mangaupdates" && input.sourceExternalId
      ? await prepareMangaUpdatesSnapshotReferences(input.sourceExternalId, input.snapshotReferences, tx) : null;
    if (input.snapshotReferences && provider === "mangaupdates" && !mangaPrepared) throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    if (item.mediaType === "manga" && provider === "mangaupdates" && !mangaPrepared && Object.keys(input.facts).length > 0) throw new Error("PROVIDER_SNAPSHOT_REQUIRED");
    const comicPrepared = input.snapshotReferences && item.mediaType === "comic" && provider === "comic-vine" && input.sourceExternalId
      ? await prepareComicVineSnapshotReferences(input.sourceExternalId, input.snapshotReferences, tx) : null;
    if (input.snapshotReferences && provider === "comic-vine" && !comicPrepared) throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    const robloxPrepared = input.snapshotReferences && item.mediaType === "roblox" && provider === "roblox" && input.sourceExternalId
      ? await prepareRobloxSnapshotReferences(input.sourceExternalId, input.snapshotReferences, tx) : null;
    if (input.snapshotReferences && provider === "roblox" && !robloxPrepared) throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    const tmdbPrepared = filmPrepared ?? seriesPrepared;
    if (input.snapshotReferences && provider === "tmdb" && !tmdbPrepared) throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    const fetchedAt = input.fetchedAt === undefined ? musicPrepared?.primary.fetchedAt ?? mangaPrepared?.primary.fetchedAt ?? animeMetadata?.primary.fetchedAt ?? robloxPrepared?.primary.fetchedAt ?? bggPrepared?.primary.fetchedAt ?? gamePrepared?.primary.fetchedAt ?? tmdbPrepared?.primary.fetchedAt ?? prepared?.primary.fetchedAt ?? now : input.fetchedAt;
    const normalizedBook = item.mediaType === "book" && isBookSnapshotProvider(provider ?? "");
    const [previous] = await tx.select({mediaItemId:mediaItemMetadata.mediaItemId,sourceProvider:mediaItemMetadata.sourceProvider,sourceExternalId:mediaItemMetadata.sourceExternalId,
      facts:mediaItemMetadata.facts}).from(mediaItemMetadata)
      .where(eq(mediaItemMetadata.mediaItemId, input.mediaItemId));
    if (input.expectedSource && ((previous?.sourceProvider ?? null) !== input.expectedSource.provider || (previous?.sourceExternalId ?? null) !== input.expectedSource.externalId)) throw new Error("PROVIDER_SOURCE_CHANGED");
    if (animeMetadata && provider === previous?.sourceProvider && input.sourceExternalId === previous.sourceExternalId) {
      await repairAniListCreatorSnapshotLinksInTransaction(tx, input.mediaItemId, input.sourceExternalId!);
    }
    if (filmPrepared && item.mediaType !== "film") throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    if (prepared && item.mediaType !== "book") throw new Error("INVALID_PROVIDER_SNAPSHOT_TARGET");
    if (input.snapshotReferences) await lockProviderSnapshotReferences(tx,input.snapshotReferences);
    if (normalizedBook && !prepared) throw new Error("PROVIDER_SNAPSHOT_REQUIRED");
    if ((item.mediaType === "film" || item.mediaType === "series") && provider === "tmdb" && !tmdbPrepared && Object.keys(input.facts).length > 0) throw new Error("PROVIDER_SNAPSHOT_REQUIRED");
    if (item.mediaType === "game" && isGameCompanyProvider(provider) && !gamePrepared && Object.keys(input.facts).length > 0) throw new Error("PROVIDER_SNAPSHOT_REQUIRED");
    if (item.mediaType === "comic" && provider === "comic-vine" && !comicPrepared && Object.keys(input.facts).length > 0) throw new Error("PROVIDER_SNAPSHOT_REQUIRED");
    if (item.mediaType === "boardgame" && provider === "bgg" && !bggPrepared && Object.keys(input.facts).length > 0) throw new Error("PROVIDER_SNAPSHOT_REQUIRED");
    const sourceFacts = musicPrepared ? { ...musicPrepared.projection.facts, ...musicPrepared.projection.genreFacts } : mangaPrepared ? mangaPrepared.projection.facts : animeMetadata ? { ...animeMetadata.projection.facts, ...animeMetadata.projection.genreFacts } : robloxPrepared ? robloxPrepared.projection.facts : comicPrepared ? comicPrepared.projection.facts : bggPrepared ? {...bggPrepared.projection.facts,...bggPrepared.projection.genreFacts,bggCreators:bggPrepared.projection.creatorReferences} : gamePrepared ? { ...gamePrepared.projection.genreFacts, ...gamePrepared.projection.platformFacts, gameCompanyReferences: gamePrepared.projection.companyReferences } : tmdbPrepared ? { ...tmdbPrepared.projection.facts, ...tmdbPrepared.projection.genreFacts } : prepared ? bookProjectionLegacyFacts(prepared.projection) : input.facts;
    const publishers = prepared && previous?.sourceProvider === provider ? await getWorkingBookPublishers(tx,input.mediaItemId,provider!) : [];
    const contributors = prepared ? [...prepared.projection.contributors,...publishers] : undefined;
    const facts = normalizedBook ? compactBookFacts(previous?.facts ?? {}) : {
      ...((robloxPrepared || comicPrepared || gamePrepared || bggPrepared) && previous?.sourceProvider === provider && previous.sourceExternalId === input.sourceExternalId ? previous.facts : {}),
      ...(item.mediaType === "book" ? compactBookFacts(previous?.facts ?? {}) : {}),
      ...(tmdbPrepared && previous?.sourceProvider === provider
        ? Object.fromEntries(Object.entries(previous.facts).filter(([key]) => !([...(seriesPrepared ? TMDB_SERIES_FACT_KEYS : TMDB_FILM_FACT_KEYS), "productionCompanies", "genres", "genreReferences"] as readonly string[]).includes(key)))
        : item.mediaType === "book" && previous?.sourceProvider === provider ? previous.facts : {}), ...(tmdbPrepared ? tmdbPrepared.projection.facts : sourceFacts),
    };
    if (mangaPrepared?.projection.fields.releaseYear) {
      await tx.update(mediaItems).set({ releaseYear: sql`coalesce(${mediaItems.releaseYear}, ${mangaPrepared.projection.fields.releaseYear})` }).where(eq(mediaItems.id, input.mediaItemId));
    }
    if (robloxPrepared) {
      for (const key of [...ROBLOX_LEGACY_FACT_KEYS, "maxPlayers", "paidAccess", "privateServers"]) delete facts[key];
      Object.assign(facts, robloxPrepared.projection.facts);
      const { releaseYear, description } = robloxPrepared.projection.fields;
      if (releaseYear || description) await tx.update(mediaItems).set({
        ...(releaseYear ? { releaseYear: sql`coalesce(${mediaItems.releaseYear}, ${releaseYear})` } : {}),
        ...(description ? { description: sql`coalesce(nullif(btrim(${mediaItems.description}), ''), ${description})` } : {}),
      }).where(eq(mediaItems.id, input.mediaItemId));
    }
    if (comicPrepared) {
      for (const key of ["publisher", "issueCount", "startYear"]) delete facts[key];
      Object.assign(facts, comicPrepared.projection.facts, { comicVineIssueStatus: comicPrepared.issue ? "complete" : comicPrepared.projection.firstIssueId ? "issue-fetch-failed" : "missing-first-issue" });
      facts.comicVinePublisherCreators = comicPrepared.projection.creators;
      const aggregatePreserved = previous?.sourceProvider === provider && previous.sourceExternalId === input.sourceExternalId && previous.facts.comicVineIssuesAggregated === true;
      if (comicPrepared.issueCreators && !aggregatePreserved) facts.comicVinePersonCreators = comicPrepared.issueCreators;
      if (comicPrepared.issueCreators && !aggregatePreserved) facts.comicVineArtistWork = comicPrepared.issueCreators.filter(ref => ref.roleCode === "artist").map(ref => ({ externalId: ref.externalId, work: ref.work }));
    }
    if (item.mediaType === "game") {
      delete facts.gameSnapshotProcessed;
      if (gamePrepared) {
        // Publish normalized reading only after complete trusted evidence is applied.
        for (const key of ["genres", "genreReferences", "platforms", "developers", "publishers", "gameCompanyReferences"]) delete facts[key];
        Object.assign(facts, gamePrepared.projection.facts, { gameSnapshotProcessed: true });
      }
    }
    if (item.mediaType === "boardgame") {
      delete facts.bggSnapshotProcessed;
      delete facts.bggSnapshotHash;
      if (bggPrepared) {
        for (const key of [...BGG_LEGACY_FACT_KEYS,...BGG_FACT_KEYS]) delete facts[key];
        Object.assign(facts,bggPrepared.projection.facts,{bggSnapshotProcessed:true,bggSnapshotHash:bggPrepared.primary.payloadHash});
      }
    }
    if (item.mediaType === "anime") {
      if (animeMetadata) {
        const preserved = previous?.sourceProvider === provider && previous.sourceExternalId === input.sourceExternalId ? previous.facts : {};
        for (const key of Object.keys(facts)) delete facts[key];
        Object.assign(facts, Object.fromEntries(Object.entries(preserved).filter(([key]) => ![...ANILIST_METADATA_FACT_KEYS, "genres", "genreReferences", "studios"].includes(key))), animeMetadata.projection.facts);
      }
      // Completion is established only by applying trusted, complete provider evidence.
      delete facts.anilistCreatorsComplete;
      delete facts.anilistCreatorsUnavailable;
    }
    await lockGenreRequestsForMetadata(tx, { mediaItemId: input.mediaItemId, facts: sourceFacts, provider, mediaType: item.mediaType });
    // Global order: media item → genre request keys → platform request keys.
    await lockPlatformRequestsForMetadata(tx, { mediaItemId: input.mediaItemId, facts: sourceFacts, provider, mediaType: item.mediaType });
    const resolved = await resolveProviderGenres({ facts: sourceFacts, provider, mediaType: item.mediaType }, tx);
    const resolvedPlatforms = await resolveProviderPlatforms({ facts: sourceFacts, provider, mediaType: item.mediaType }, tx);
    const [row] = await tx
      .insert(mediaItemMetadata)
      .values({
        mediaItemId: input.mediaItemId,
        facts,
        sourceProvider: provider,
        sourceExternalId: musicPrepared?.projection.externalId ?? bggPrepared?.projection.externalId ?? gamePrepared?.projection.externalId ?? tmdbPrepared?.projection.externalId ?? prepared?.projection.externalId ?? input.sourceExternalId ?? null,
        sourceUrl: musicPrepared?.projection.sourceUrl ?? mangaPrepared?.projection.sourceUrl ?? animeMetadata?.projection.sourceUrl ?? robloxPrepared?.projection.sourceUrl ?? bggPrepared?.projection.sourceUrl ?? gamePrepared?.projection.sourceUrl ?? input.sourceUrl ?? tmdbPrepared?.projection.sourceUrl ?? prepared?.projection.sourceUrl ?? null,
        fetchedAt,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: mediaItemMetadata.mediaItemId,
        set: {
          facts,
          sourceProvider: provider,
          sourceExternalId: musicPrepared?.projection.externalId ?? bggPrepared?.projection.externalId ?? gamePrepared?.projection.externalId ?? tmdbPrepared?.projection.externalId ?? prepared?.projection.externalId ?? input.sourceExternalId ?? null,
          sourceUrl: musicPrepared?.projection.sourceUrl ?? mangaPrepared?.projection.sourceUrl ?? animeMetadata?.projection.sourceUrl ?? robloxPrepared?.projection.sourceUrl ?? bggPrepared?.projection.sourceUrl ?? gamePrepared?.projection.sourceUrl ?? input.sourceUrl ?? tmdbPrepared?.projection.sourceUrl ?? prepared?.projection.sourceUrl ?? null,
          fetchedAt,
          updatedAt: now,
        },
      })
      .returning({...getTableColumns(mediaItemMetadata),facts:mediaItemMetadata.facts});

    const providerParts = seriesPrepared?.projection.parts ?? input.parts;
    const partsResult = providerParts !== undefined && provider
      ? await syncProviderTitleParts(tx, { mediaItemId: input.mediaItemId, provider, parts: providerParts })
      : { posters: [], conflicts: [] };
    for (const poster of partsResult.posters) {
      await createJobRun({ type: "media.title-part-poster", payload: poster, source: "event",
        maxAttempts: 3, retryBaseSeconds: 60, retryMaxSeconds: 3600, timeoutSeconds: 120 }, now, tx);
    }
    // Client candidates do not carry parts. Refresh the trusted provider response after source selection.
    if (input.requestProviderParts && !seriesPrepared && provider === "tmdb" && item.mediaType === "series" && input.sourceExternalId) {
      await createJobRun({ type: "media.metadata-backfill", payload: { mediaItemId: input.mediaItemId, partsOnly: true }, source: "event",
        maxAttempts: 3, retryBaseSeconds: 60, retryMaxSeconds: 3600, timeoutSeconds: 300 }, now, tx);
    }

    if (input.requestProviderParts && musicPrepared) {
      await enqueueMusicBrainzDiscography(tx, input.mediaItemId, musicPrepared.projection.externalId);
    }

    // Book adapters own contributors only; do not erase independent normalized
    // genre/platform decisions when their projection supplies neither roster.
    if (!prepared && !robloxPrepared) {
    await syncMediaItemProviderGenres(tx, { mediaItemId: input.mediaItemId, provider, genres: resolved.genres });
    await syncGenreRequestOccurrences(tx, { mediaItemId: input.mediaItemId, provider, mediaType: item.mediaType,
      externalGenres: extractExternalGenres(sourceFacts) });

    await syncMediaItemProviderPlatforms(tx, { mediaItemId: input.mediaItemId, provider, platforms: resolvedPlatforms.platforms });
    await syncPlatformRequestOccurrences(tx, { mediaItemId: input.mediaItemId, provider, mediaType: item.mediaType,
      externalPlatforms: item.mediaType === "game" ? extractExternalPlatforms(sourceFacts) : [] });

    }
    if (musicPrepared || mangaPrepared || prepared || animeMetadata || tmdbPrepared || gamePrepared || bggPrepared || robloxPrepared || Object.keys(input.facts).length > 0) {
      await tx.update(mediaItems).set({ metadataIssueCode: null })
        .where(eq(mediaItems.id, input.mediaItemId));
    }

    if (item.mediaType === "boardgame" && previous && (previous.sourceProvider !== provider || previous.sourceExternalId !== input.sourceExternalId)) {
      await syncProviderCreators(tx,{mediaItemId:input.mediaItemId,provider:null,mediaType:"boardgame",facts:{}});
    }
    if (item.mediaType === "game" && previous && (previous.sourceProvider !== provider || previous.sourceExternalId !== input.sourceExternalId)) {
      await tx.delete(gameCompanyRosters).where(eq(gameCompanyRosters.mediaItemId, input.mediaItemId));
      await syncProviderCreators(tx, { mediaItemId: input.mediaItemId, provider: null, mediaType: "game", facts: {} });
    }
    if (item.mediaType === "game" && isGameCompanyProvider(provider) && input.sourceExternalId) {
      const references = gamePrepared?.projection.companyReferences ?? extractGameCompanyReferences(sourceFacts, provider);
      if (references !== null) await saveGameCompanyRoster(tx, { mediaItemId: input.mediaItemId, provider, sourceExternalId: input.sourceExternalId, references, enqueueEnrichment: input.enqueueCompanyLogos !== false });
    } else if (provider !== "musicbrainz" && !(item.mediaType === "manga" && provider === "mangaupdates") && !robloxPrepared && !(item.mediaType === "comic" && provider === "comic-vine") && !(item.mediaType === "anime" && ["anilist", "jikan"].includes(provider ?? "")) && !tmdbPrepared && !(provider === "tmdb" && (item.mediaType === "film" || item.mediaType === "series"))) await syncProviderCreators(tx, { mediaItemId: input.mediaItemId, provider, mediaType: item.mediaType, facts: sourceFacts, contributors });
    if (item.mediaType === "manga" && previous?.sourceProvider === "mangaupdates" && (provider !== previous.sourceProvider || input.sourceExternalId !== previous.sourceExternalId)) {
      await syncMangaUpdatesCreators(tx, input.mediaItemId, [], false);
      await tx.update(mediaItems).set({ shikimoriEnrichmentAttemptedAt: null }).where(eq(mediaItems.id, input.mediaItemId));
    }
    if (item.mediaType === "music" && previous?.sourceProvider === "musicbrainz" && (provider !== previous.sourceProvider || (musicPrepared?.projection.externalId ?? input.sourceExternalId) !== previous.sourceExternalId)) {
      await syncMusicBrainzCreators(tx, input.mediaItemId, []);
    }
    if (musicPrepared) {
      await syncMusicBrainzCreators(tx, input.mediaItemId, musicBrainzCreatorReferences(musicPrepared.raw));
      await attachProviderSnapshots(tx, { entityType: "media-item", entityId: String(input.mediaItemId) }, [{ id: musicPrepared.primary.id, payloadHash: musicPrepared.primary.payloadHash, purpose: "primary" }], { kind: "system" });
    }
    if (mangaPrepared) {
      await syncMangaUpdatesCreators(tx, input.mediaItemId, mangaPrepared.projection.creators);
      await attachProviderSnapshots(tx, { entityType: "media-item", entityId: String(input.mediaItemId) }, [{ id: mangaPrepared.primary.id, payloadHash: mangaPrepared.primary.payloadHash, purpose: "primary" }], { kind: "system" });
    }
    if (item.mediaType === "manga" && provider === "mangaupdates" && !mangaPrepared && input.requestProviderParts && input.sourceExternalId) {
      await createJobRun({ type: "media.metadata-backfill", payload: { mediaItemId: input.mediaItemId, force: true }, source: "event", maxAttempts: 3, timeoutSeconds: 300, retryBaseSeconds: 60, retryMaxSeconds: 3600 }, now, tx);
    }
    if (robloxPrepared) {
      await syncRobloxCreator(tx, input.mediaItemId, robloxPrepared.projection.creator);
      await attachProviderSnapshots(tx, { entityType: "media-item", entityId: String(input.mediaItemId) }, [{ id: robloxPrepared.primary.id, payloadHash: robloxPrepared.primary.payloadHash, purpose: "primary" }], { kind: "system" });
    }
    if (item.mediaType === "roblox" && provider === "roblox" && !robloxPrepared && input.requestProviderParts && input.sourceExternalId) {
      await createJobRun({ type: "media.metadata-backfill", payload: { mediaItemId: input.mediaItemId, force: true }, source: "event", maxAttempts: 3, timeoutSeconds: 300, retryBaseSeconds: 60, retryMaxSeconds: 3600 }, now, tx);
    }
    if (item.mediaType === "anime") {
      const sourceChanged = previous && (provider !== previous.sourceProvider || (input.sourceExternalId ?? null) !== previous.sourceExternalId);
      if (sourceChanged) await clearAniListCreators(tx, input.mediaItemId);
      if (animeMetadata) await attachProviderSnapshots(tx, { entityType: "media-item", entityId: String(input.mediaItemId) }, [
        { id: animeMetadata.primary.id, payloadHash: animeMetadata.primary.payloadHash, purpose: "primary" },
      ], { kind: "system" });
      if (animePrepared) {
        await attachProviderSnapshots(tx, {entityType:"media-item",entityId:String(input.mediaItemId)}, [
          {id:animePrepared.id,payloadHash:animePrepared.payloadHash,purpose:"dependency"},
        ], {kind:"system"});
        await syncAniListCreators(tx, input.mediaItemId);
      } else if (!sourceChanged && previous?.facts.anilistCreatorsComplete === true) {
        // A metadata-only edit must not erase the durable roster completion marker.
        await tx.update(mediaItemMetadata).set({facts:sql`(${mediaItemMetadata.facts} - 'studios') || '{"anilistCreatorsComplete":true}'::jsonb`}).where(eq(mediaItemMetadata.mediaItemId,input.mediaItemId));
      }
      if (input.requestProviderParts && !animePrepared && ["anilist", "jikan"].includes(provider ?? "")) {
        await createJobRun({type:"media.metadata-backfill",payload:{mediaItemId:input.mediaItemId,creatorsOnly:true},source:"event",maxAttempts:3,timeoutSeconds:300,retryBaseSeconds:60,retryMaxSeconds:3600},now,tx);
      }
    }
    if (item.mediaType === "comic" && previous?.sourceProvider === "comic-vine" && (provider !== previous.sourceProvider || (input.sourceExternalId ?? null) !== previous.sourceExternalId)) {
      await syncComicVineCreators(tx, input.mediaItemId, [], [], false);
    }
    if (comicPrepared) {
      const accumulated = facts.comicVineIssuesAggregated === true && Array.isArray(facts.comicVinePersonCreators)
        ? facts.comicVinePersonCreators as import("@/lib/providers/comic-vine-adapter").ComicVineCreatorReference[] : comicPrepared.issueCreators;
      await syncComicVineCreators(tx, input.mediaItemId, comicPrepared.projection.creators, accumulated);
      await attachProviderSnapshots(tx, {entityType:"media-item",entityId:String(input.mediaItemId)}, [{id:comicPrepared.primary.id,payloadHash:comicPrepared.primary.payloadHash,purpose:"primary"}], {kind:"system"});
      if (comicPrepared.issue) await attachPartProviderSnapshot(tx, input.mediaItemId, {id:comicPrepared.issue.id,payloadHash:comicPrepared.issue.payloadHash});
    }
    if (item.mediaType === "comic" && provider === "comic-vine" && !comicPrepared && input.requestProviderParts && input.sourceExternalId) {
      await createJobRun({type:"media.metadata-backfill",payload:{mediaItemId:input.mediaItemId,force:true},source:"event",maxAttempts:3,timeoutSeconds:300,retryBaseSeconds:60,retryMaxSeconds:3600},now,tx);
    }
    if (bggPrepared) await attachProviderSnapshots(tx,{entityType:"media-item",entityId:String(input.mediaItemId)},[
      {id:bggPrepared.primary.id,payloadHash:bggPrepared.primary.payloadHash,purpose:"primary"},
    ],{kind:"system"});
    if (item.mediaType === "boardgame" && provider === "bgg" && !bggPrepared && input.requestProviderParts && input.sourceExternalId) {
      await createJobRun({type:"media.metadata-backfill",payload:{mediaItemId:input.mediaItemId,force:true},source:"event",maxAttempts:3,timeoutSeconds:300,retryBaseSeconds:60,retryMaxSeconds:3600},now,tx);
    }
    if (gamePrepared) await attachProviderSnapshots(tx, {entityType:"media-item",entityId:String(input.mediaItemId)}, [
      {id:gamePrepared.primary.id,payloadHash:gamePrepared.primary.payloadHash,purpose:"primary"},
    ], {kind:"system"});
    if (item.mediaType === "game" && isGameCompanyProvider(provider) && !gamePrepared && input.requestProviderParts && input.sourceExternalId) {
      await createJobRun({type:"media.metadata-backfill",payload:{mediaItemId:input.mediaItemId,force:true},source:"event",maxAttempts:3,timeoutSeconds:300,retryBaseSeconds:60,retryMaxSeconds:3600},now,tx);
    }
    if (tmdbPrepared) await attachProviderSnapshots(tx,{entityType:"media-item",entityId:String(input.mediaItemId)},[
      {id:tmdbPrepared.primary.id,payloadHash:tmdbPrepared.primary.payloadHash,purpose:"primary"},
    ],{kind:"system"});
    if (!filmPrepared && item.mediaType === "film" && previous?.sourceProvider === "tmdb"
      && (provider !== previous.sourceProvider || (input.sourceExternalId ?? null) !== previous.sourceExternalId)) {
      await syncTmdbCompanyCreators(tx, input.mediaItemId, []);
      await syncTmdbDirectorCreators(tx, input.mediaItemId, []);
    }
    if (!seriesPrepared && item.mediaType === "series" && previous?.sourceProvider === "tmdb"
      && (provider !== previous.sourceProvider || (input.sourceExternalId ?? null) !== previous.sourceExternalId)) {
      await clearTmdbSeriesCreators(tx, input.mediaItemId);
    }
    if (seriesPrepared) await syncTmdbSeriesCreators(tx, input.mediaItemId, { enqueueLogos: input.enqueueCompanyLogos !== false });
    if (filmPrepared) {
      await syncTmdbFilmCompanies(tx, input.mediaItemId, { enqueueLogos: input.enqueueCompanyLogos !== false });
      await syncTmdbFilmDirectors(tx, input.mediaItemId);
    }
    if (prepared) await attachProviderSnapshots(tx,{entityType:"media-item",entityId:String(input.mediaItemId)},[
      {id:prepared.primary.id,payloadHash:prepared.primary.payloadHash,purpose:"primary"},
      ...prepared.dependencies.map(row=>({id:row.id,payloadHash:row.payloadHash,purpose:"dependency" as const})),
    ],{kind:"system"});
    if (input.jobGuard && input.checkpoint) {
      const {jobRuns}=await import("@/db/schema");
      await tx.update(jobRuns).set({payload:input.checkpoint,updatedAt:now}).where(eq(jobRuns.id,input.jobGuard.runId));
    }
    const [genreRow] = await tx.select({ genres: mediaItemGenresJsonSql(), platforms: mediaItemPlatformsJsonSql(), writerCreators: entryProviderWriterCreatorsJsonSql(), facts:mediaMetadataFactsSql() }).from(mediaItems)
      .leftJoin(mediaItemMetadata,eq(mediaItemMetadata.mediaItemId,mediaItems.id)).where(eq(mediaItems.id, input.mediaItemId));
    await guardSnapshotJob(tx,input.jobGuard);
    return {
      partConflicts: partsResult.conflicts,
      metadata: mapMediaItemMetadata({...row,facts:genreRow.facts??{}}, genreRow.genres, genreRow.platforms, item.mediaType === "book" ? genreRow.writerCreators : undefined),
      title: item.title, mediaType: item.mediaType, unmapped: resolved.unmapped,
      unmappedPlatforms: resolvedPlatforms.unmapped,
      shouldWarnPlatforms: hasNewUnmappedPlatforms({
        unmapped: resolvedPlatforms.unmapped, provider,
        previousProvider: previous?.sourceProvider ?? null, previousFacts: previous?.facts ?? null,
      }),
      shouldWarn: hasNewUnmappedGenres({
        unmapped: resolved.unmapped, provider,
        previousProvider: previous?.sourceProvider ?? null, previousFacts: previous?.facts ?? null,
      }),
    };
  };
  const result = transaction ? await work(transaction) : await db.transaction(work);
  if (result.partConflicts.length) {
    await logSystemActivity({ action: "media.parts.sync-conflict", entityId: input.mediaItemId, entityLabel: result.title,
      message: "При обновлении частей записи обнаружен конфликт источников или нумерации.", severity: "warning",
      metadata: { provider, conflicts: result.partConflicts } });
  }
  if (result.shouldWarn && !provider) {
    await logSystemActivity({
      action: "media.genres.unmapped", entityId: input.mediaItemId, entityLabel: result.title,
      message: "Для части жанров записи не найдены внутренние соответствия.", severity: "warning",
      metadata: { provider, mediaType: result.mediaType, reason: provider ? "unmapped-value" : "missing-provider",
        genres: result.unmapped.map((genre) => ({ name: genre.name, id: genre.id })) },
    });
  }
  if (result.shouldWarnPlatforms && !provider) {
    await logSystemActivity({
      action: "media.platforms.unmapped", entityId: input.mediaItemId, entityLabel: result.title,
      message: "Для части платформ записи не найдены внутренние соответствия.", severity: "warning",
      metadata: { provider, mediaType: result.mediaType, reason: "missing-provider",
        platforms: result.unmappedPlatforms.map((platform) => ({ name: platform.name })) },
    });
  }
  return result.metadata;
}

export async function deleteMediaItemMetadata(mediaItemId: number) {
  await db.transaction(async (tx) => {
    const [item] = await tx.select({ id: mediaItems.id, mediaType: mediaItems.mediaType }).from(mediaItems).where(eq(mediaItems.id, mediaItemId)).for("update");
    if (item?.mediaType === "series") await clearTmdbSeriesCreators(tx, mediaItemId);
    if (item?.mediaType === "anime") await clearAniListCreators(tx, mediaItemId);
    if (item?.mediaType === "manga") await syncMangaUpdatesCreators(tx, mediaItemId, [], false);
    if (item?.mediaType === "music") {
      const [source] = await tx.select({ facts: mediaItemMetadata.facts }).from(mediaItemMetadata)
        .where(eq(mediaItemMetadata.mediaItemId, mediaItemId));
      if (source?.facts.musicBrainzWork === true) throw new Error("PROVIDER_SOURCE_CHANGED");
    }
    await tx.delete(mediaItemMetadata).where(eq(mediaItemMetadata.mediaItemId, mediaItemId));
    await tx.delete(gameCompanyRosters).where(eq(gameCompanyRosters.mediaItemId, mediaItemId));
    await syncProviderCreators(tx, { mediaItemId, provider: null, mediaType: "", facts: {} });
    await syncGenreRequestOccurrences(tx, { mediaItemId, provider: null, mediaType: "", externalGenres: [] });
    await syncMediaItemProviderGenres(tx, { mediaItemId, provider: null, genres: [] });
    await syncPlatformRequestOccurrences(tx, { mediaItemId, provider: null, mediaType: "", externalPlatforms: [] });
    await syncMediaItemProviderPlatforms(tx, { mediaItemId, provider: null, platforms: [] });
  });
}

const hasMetadataSourceSql = sql`(
  ${mediaItemMetadata.sourceProvider} is not null
  and btrim(${mediaItemMetadata.sourceProvider}) <> ''
  and ${mediaItemMetadata.sourceExternalId} is not null
  and btrim(${mediaItemMetadata.sourceExternalId}) <> ''
)`

const missingMetadataFactsSql = sql`case when ${mediaItems.mediaType}='book' and ${bookSnapshotProviderSql()}
 then ${mediaItemMetadata.fetchedAt} is null
 when ${mediaItems.mediaType}='anime' and ${mediaItemMetadata.sourceProvider}='anilist'
 then (${missingAniListMetadataSnapshotSql()} or ${hasPrimaryAniListCreatorSnapshotSql()})
 else (${mediaItemMetadata.fetchedAt} is null or ${mediaItemMetadata.facts} = '{}'::jsonb) end`

export const METADATA_REFRESH_MEDIA_TYPES = ["series", "anime"] as const

export type MediaMetadataJobItem = {
  id: number
  mediaType: string
  platformCode: string | null
  metadataAttemptedAt: Date | null
  originalTitle: string | null
  releaseYear: number | null
  sourceExternalId: string | null
  sourceProvider: string | null
  title: string
}

function mapMetadataJobItem(row: {
  id: number
  mediaType: string
  platformCode: string | null
  metadataAttemptedAt: Date | null
  originalTitle: string | null
  releaseYear: number | null
  sourceExternalId: string | null
  sourceProvider: string | null
  title: string
}): MediaMetadataJobItem {
  return {
    id: row.id,
    mediaType: row.mediaType,
    platformCode: row.platformCode,
    metadataAttemptedAt: row.metadataAttemptedAt,
    originalTitle: row.originalTitle,
    releaseYear: row.releaseYear,
    sourceExternalId: row.sourceExternalId,
    sourceProvider: row.sourceProvider,
    title: row.title,
  }
}

const metadataJobItemSelect = {
  id: mediaItems.id,
  mediaType: mediaItems.mediaType,
  platformCode: mediaCarriers.code,
  metadataAttemptedAt: mediaItems.metadataAttemptedAt,
  originalTitle: mediaItems.originalTitle,
  releaseYear: mediaItems.releaseYear,
  sourceExternalId: mediaItemMetadata.sourceExternalId,
  sourceProvider: mediaItemMetadata.sourceProvider,
  title: mediaItems.title,
}

type MissingMetadataSelection = {
  limit?: number
  mediaItemId?: number
  partsOnly?: boolean
  force?: boolean
  mediaType?: string
};

/** A frozen batch resumes by bounded PK lookups, independent of changing missing-facts predicates. */
export async function getMetadataBackfillItemsByIds(ids: readonly number[], options: MissingMetadataSelection) {
  if (!ids.length) return [];
  const rows = await db.select(metadataJobItemSelect).from(mediaItems)
    .leftJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, mediaItems.id))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .where(and(inArray(mediaItems.id, [...ids]), eq(mediaItems.metadataSearchDisabled, false),
      options.partsOnly && options.mediaItemId ? undefined : eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
      options.mediaType ? eq(mediaItems.mediaType, options.mediaType) : undefined,
      options.mediaItemId ? eq(mediaItems.id, options.mediaItemId) : undefined));
  return rows.map(mapMetadataJobItem);
}

export function getMediaItemsMissingMetadataQuery(input: MissingMetadataSelection = {}) {
  const knownMissing = and(hasMetadataSourceSql, missingMetadataFactsSql)
  const unmatched = sql`not ${hasMetadataSourceSql}`
  const conditions = [
    eq(mediaItems.metadataSearchDisabled, false),
    sql`not coalesce(${mediaItemMetadata.facts} @> '{"musicBrainzWork":true}'::jsonb, false)`,
    input.partsOnly && input.mediaItemId ? undefined : eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
    input.partsOnly ? and(eq(mediaItems.mediaType, "series"), eq(mediaItemMetadata.sourceProvider, "tmdb"), hasMetadataSourceSql,
      input.mediaItemId || input.force ? undefined : sql`not exists (select 1 from ${titleParts} where ${titleParts.mediaItemId} = ${mediaItems.id} and ${titleParts.sourceProvider} = 'tmdb')`) : input.force ? undefined : or(knownMissing, unmatched),
    input.mediaType ? eq(mediaItems.mediaType, input.mediaType) : undefined,
  ]

  if (input.mediaItemId) {
    conditions.push(eq(mediaItems.id, input.mediaItemId))
  }

  const query = db
    .select(metadataJobItemSelect)
    .from(mediaItems)
    .leftJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, mediaItems.id))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .where(and(...conditions))
    .orderBy(
      sql`case when ${knownMissing} then 0 else 1 end`,
      sql`${mediaItems.metadataAttemptedAt} asc nulls first`,
      asc(mediaItems.id),
    )

  return input.limit ? query.limit(input.limit) : query
}

export async function getMediaItemsMissingMetadata(input: MissingMetadataSelection = {}) {
  const rows = await getMediaItemsMissingMetadataQuery(input)
  return rows.map(mapMetadataJobItem)
}

export async function getMediaItemsStaleMetadata(input: {
  limit?: number
  mediaItemId?: number
  staleDays: number
}) {
  const conditions = [
    eq(mediaItems.metadataSearchDisabled, false),
    sql`not coalesce(${mediaItemMetadata.facts} @> '{"musicBrainzWork":true}'::jsonb, false)`,
    eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
    hasMetadataSourceSql,
    sql`not ${missingMetadataFactsSql}`,
    inArray(mediaItems.mediaType, [...METADATA_REFRESH_MEDIA_TYPES]),
    sql`${mediaItemMetadata.fetchedAt} < now() - (${input.staleDays}::int * interval '1 day')`,
  ]

  if (input.mediaItemId) {
    conditions.push(eq(mediaItems.id, input.mediaItemId))
  }

  const query = db
    .select(metadataJobItemSelect)
    .from(mediaItems)
    .innerJoin(mediaItemMetadata, eq(mediaItemMetadata.mediaItemId, mediaItems.id))
    .leftJoin(mediaCarriers, eq(mediaCarriers.id, mediaItems.mediaCarrierId))
    .where(and(...conditions))
    .orderBy(
      sql`${mediaItems.metadataAttemptedAt} asc nulls first`,
      asc(mediaItems.id),
    )

  const rows = await (input.limit ? query.limit(input.limit) : query)
  return rows.map(mapMetadataJobItem)
}

export async function markMediaItemMetadataAttempt(mediaItemId: number, issueCode: MetadataIssueCode | null, jobGuard?:SnapshotJobGuard) {
  await withSnapshotJobGuard(jobGuard, async tx=>{
    await tx.update(mediaItems).set({metadataAttemptedAt:new Date(),metadataIssueCode:issueCode}).where(eq(mediaItems.id,mediaItemId));
  });
}

export async function setMediaItemMetadataSearchDisabled(mediaItemId: number, disabled: boolean) {
  const [item] = await db.update(mediaItems)
    .set({ metadataSearchDisabled: disabled, updatedAt: new Date() })
    .where(eq(mediaItems.id, mediaItemId))
    .returning({ id: mediaItems.id, title: mediaItems.title });
  return item ?? null;
}
