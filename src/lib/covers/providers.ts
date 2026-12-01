import { fanartTvProvider } from "@/lib/covers/providers/fanart-tv";
import { mangaUpdatesProvider } from "@/lib/covers/providers/mangaupdates";
import type { MediaProvider } from "@/lib/covers/types";
import { bggProvider } from "@/lib/covers/providers/bgg";
import { anilistProvider } from "@/lib/covers/providers/anilist";
import { comicVineProvider } from "@/lib/covers/providers/comic-vine";
import { fantLabProvider } from "@/lib/covers/providers/fantlab";
import { googleBooksProvider } from "@/lib/covers/providers/google-books";
import { igdbProvider } from "@/lib/covers/providers/igdb";
import { jikanProvider } from "@/lib/covers/providers/jikan";
import { openLibraryProvider } from "@/lib/covers/providers/open-library";
import { rawgProvider } from "@/lib/covers/providers/rawg";
import { robloxProvider } from "@/lib/covers/providers/roblox";
import { createTmdbProvider } from "@/lib/covers/providers/tmdb";

export const COVER_PROVIDERS = [
  fanartTvProvider,
  {
    code: "musicbrainz",
    mediaTypes: ["music"],
    async getCoverCandidatesByTitleSource(input, options) {
      const { getMusicBrainzArtistPhotos } = await import("@/lib/providers/musicbrainz-photos");
      return getMusicBrainzArtistPhotos(input, options);
    },
    async checkConnection() {
      const { checkMusicBrainzConnection } = await import("@/lib/providers/musicbrainz");
      return checkMusicBrainzConnection();
    },
    async searchTitleCandidates(input, options) {
      const { searchMusicBrainzArtists } = await import("@/lib/providers/musicbrainz-sql");
      const rows = await searchMusicBrainzArtists(input.query, options.candidateLimit);
      return rows.map(row => ({ id: `musicbrainz:${row.id}`, provider: "musicbrainz" as const, externalId:row.id,mediaType:"music" as const,title:row.name ?? "",originalTitle:row.name,description:null,subtitle:typeof row.disambiguation === "string" ? row.disambiguation : null,coverUrl:null,sourcePageUrl:`https://musicbrainz.org/artist/${row.id}`,releaseYear:row.artist_type === "Group" && typeof row.begin_date === "string" ? Number(row.begin_date.slice(0,4)) || null : null }));
    },
    async getTitleMetadata(input, options) {
      const { fetchMusicBrainzMetadata } = await import("@/lib/providers/musicbrainz-service");
      return fetchMusicBrainzMetadata(input, options);
    },
  },
  mangaUpdatesProvider,
  bggProvider,
  createTmdbProvider("film"),
  createTmdbProvider("series"),
  comicVineProvider,
  openLibraryProvider,
  googleBooksProvider,
  fantLabProvider,
  igdbProvider,
  rawgProvider,
  robloxProvider,
  jikanProvider,
  anilistProvider,
  createTmdbProvider("anime"),
] as const satisfies readonly MediaProvider[];
