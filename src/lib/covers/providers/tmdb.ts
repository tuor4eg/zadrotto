import { getProviderGenreReferences } from "@/lib/media/genres";
import type { CoverCandidate, MediaProvider, MediaTitleCandidate } from "@/lib/covers/types";
import {
  buildUrl,
  fetchSearchJson,
  getFirstYear,
  normalizeSearchQuery,
} from "@/lib/covers/providers/shared";

type TmdbSearchResponse = {
  total_pages?: number;
  results?: Array<{
    id?: number;
    title?: string;
    name?: string;
    original_title?: string;
    original_name?: string;
    original_language?: string | null;
    overview?: string | null;
    poster_path?: string | null;
    release_date?: string;
    first_air_date?: string;
    popularity?: number;
  }>;
};

type TmdbImagesResponse = {
  posters?: Array<{
    file_path?: string | null;
    width?: number;
    height?: number;
    iso_639_1?: string | null;
    vote_average?: number;
    vote_count?: number;
  }>;
};

type TmdbMovieDetailsResponse = {
  genres?: Array<{
    id?: number;
    name?: string;
  }>;
  id?: number;
  original_language?: string | null;
  production_companies?: Array<{
    name?: string;
  }>;
  production_countries?: Array<{
    iso_3166_1?: string;
    name?: string;
  }>;
  runtime?: number | null;
};

type TmdbSeriesDetailsResponse = {
  id?: number;
  episode_run_time?: Array<number | null | undefined>;
  first_air_date?: string | null;
  genres?: Array<{
    id?: number;
    name?: string;
  }>;
  last_air_date?: string | null;
  networks?: Array<{
    name?: string;
  }>;
  number_of_episodes?: number | null;
  number_of_seasons?: number | null;
  seasons?: Array<{ id?: number; season_number?: number; name?: string | null; overview?: string | null; air_date?: string | null; poster_path?: string | null; episode_count?: number | null }>;
  status?: string | null;
};

function getUniqueTmdbImageLanguages(originalLanguage: string | null | undefined) {
  return [originalLanguage, "null", "en", "ru"]
    .filter((language): language is string => Boolean(language))
    .filter((language, index, languages) => languages.indexOf(language) === index);
}

function getTmdbPosterLanguageRank(
  language: string | null | undefined,
  originalLanguage: string | null | undefined,
) {
  if (language && originalLanguage && language === originalLanguage) {
    return 0;
  }

  if (language === null) {
    return 1;
  }

  if (language === "en") {
    return 2;
  }

  if (language === "ru") {
    return 3;
  }

  return 4;
}

function sortTmdbPosters(
  posters: NonNullable<TmdbImagesResponse["posters"]>,
  originalLanguage: string | null | undefined,
) {
  return [...posters].sort((left, right) => {
    const languageDifference =
      getTmdbPosterLanguageRank(left.iso_639_1, originalLanguage) -
      getTmdbPosterLanguageRank(right.iso_639_1, originalLanguage);

    if (languageDifference !== 0) {
      return languageDifference;
    }

    const voteCountDifference = (right.vote_count ?? 0) - (left.vote_count ?? 0);

    if (voteCountDifference !== 0) {
      return voteCountDifference;
    }

    return (right.vote_average ?? 0) - (left.vote_average ?? 0);
  });
}

type TmdbMediaType = "anime" | "film" | "series";

function getTmdbType(mediaType: TmdbMediaType) {
  return mediaType === "film" ? "movie" : "tv";
}

function getTmdbTitle(
  item: NonNullable<TmdbSearchResponse["results"]>[number],
  fallbackTitle: string,
) {
  return item.title ?? item.name ?? item.original_title ?? item.original_name ?? fallbackTitle;
}

function getTmdbOriginalTitle(
  item: NonNullable<TmdbSearchResponse["results"]>[number],
  title: string,
) {
  const originalTitle = item.original_title ?? item.original_name ?? null;

  return originalTitle && originalTitle !== title ? originalTitle : null;
}

function getTmdbYear(item: NonNullable<TmdbSearchResponse["results"]>[number]) {
  return getFirstYear(item.release_date ?? item.first_air_date) ?? null;
}

function getTmdbNames(values: Array<{ name?: string } | undefined> | undefined) {
  return [...new Set((values ?? []).map((value) => value?.name?.trim()).filter(Boolean))];
}

function getTmdbProductionCountries(values: TmdbMovieDetailsResponse["production_countries"]) {
  return [
    ...new Set(
      (values ?? [])
        .map((value) => value.name?.trim() || value.iso_3166_1?.trim())
        .filter(Boolean),
    ),
  ];
}

function getPositiveTmdbRuntime(value: number | null | undefined) {
  return typeof value === "number" && value > 0 ? value : null;
}

function getTmdbAverageEpisodeRuntimeMinutes(details: TmdbSeriesDetailsResponse) {
  const episodeRunTimes =
    details.episode_run_time
      ?.map(getPositiveTmdbRuntime)
      .filter((value): value is number => value !== null) ?? [];

  if (episodeRunTimes.length > 0) {
    return Math.round(
      episodeRunTimes.reduce((sum, value) => sum + value, 0) / episodeRunTimes.length,
    );
  }

  return null;
}

function createTmdbClient(input: { accessToken: string; mediaType: TmdbMediaType; request?: typeof fetchSearchJson }) {
  const tmdbType = getTmdbType(input.mediaType);
  const headers = { Authorization: `Bearer ${input.accessToken}` };
  const request = input.request ?? fetchSearchJson;

  return {
    tmdbType,
    searchTitles(query: string, releaseYear?: number | null) {
      const url = buildUrl(`https://api.themoviedb.org/3/search/${tmdbType}`, {
        query,
        include_adult: false,
        language: "ru-RU",
        page: 1,
        ...(releaseYear ? (tmdbType === "movie" ? { year: releaseYear } : { first_air_date_year: releaseYear }) : {}),
      });

      return request<TmdbSearchResponse>(url, { headers });
    },
    findByImdb(imdbId: string) {
      const url = buildUrl(`https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}`, {
        external_source: "imdb_id", language: "ru-RU",
      });
      return request<{ movie_results?: TmdbSearchResponse["results"]; tv_results?: TmdbSearchResponse["results"] }>(url, { headers });
    },
    searchImages(id: number, originalLanguage: string | null | undefined) {
      const imagesUrl = buildUrl(`https://api.themoviedb.org/3/${tmdbType}/${id}/images`, {
        include_image_language: getUniqueTmdbImageLanguages(originalLanguage).join(","),
      });

      return request<TmdbImagesResponse>(imagesUrl, { headers });
    },
    searchMetadata(id: number) {
      const metadataUrl = buildUrl(`https://api.themoviedb.org/3/${tmdbType}/${id}`, {
        language: "ru-RU",
      });

      return request<(TmdbMovieDetailsResponse | TmdbSeriesDetailsResponse) & NonNullable<TmdbSearchResponse["results"]>[number]>(metadataUrl, { headers });
    },
    sourcePageUrl(id: number) {
      return `https://www.themoviedb.org/${tmdbType}/${id}`;
    },
    posterUrl(path: string) {
      return `https://image.tmdb.org/t/p/w780${path}`;
    },
  };
}

type TmdbWorkType = "film" | "series";

export function createTmdbCandidateLookup(accessToken: string, request: typeof fetchSearchJson) {
  function toCandidate(item: NonNullable<TmdbSearchResponse["results"]>[number], mediaType: TmdbWorkType) {
    const title = getTmdbTitle(item, "").trim();
    if (!title || !Number.isSafeInteger(item.id) || !item.id || item.id < 1) return null;
    return {
      externalId: String(item.id), mediaType, title,
      originalTitle: getTmdbOriginalTitle(item, title), releaseYear: getTmdbYear(item),
    };
  }

  return {
    async byId(mediaType: TmdbWorkType, externalId: string) {
      if (!/^[1-9]\d*$/.test(externalId) || !Number.isSafeInteger(Number(externalId))) throw new Error("invalid-tmdb-id");
      const client = createTmdbClient({ accessToken, mediaType, request });
      const result = await client.searchMetadata(Number(externalId));
      if (String(result?.id) !== externalId) throw new Error("invalid-tmdb-response");
      const candidate = toCandidate(result, mediaType);
      if (!candidate) throw new Error("invalid-tmdb-response");
      return candidate;
    },
    async byImdb(imdbId: string) {
      const result = await createTmdbClient({ accessToken, mediaType: "film", request }).findByImdb(imdbId);
      if (!Array.isArray(result?.movie_results) || !Array.isArray(result.tv_results)) throw new Error("invalid-tmdb-response");
      return [...result.movie_results.map((item) => toCandidate(item, "film")),
        ...result.tv_results.map((item) => toCandidate(item, "series"))].map((candidate) => {
        if (!candidate) throw new Error("invalid-tmdb-response");
        return candidate;
      });
    },
    async byTitle(mediaType: TmdbWorkType, title: string, releaseYear: number) {
      const result = await createTmdbClient({ accessToken, mediaType, request }).searchTitles(title, releaseYear);
      if (!Array.isArray(result?.results) || !Number.isInteger(result.total_pages)) throw new Error("invalid-tmdb-response");
      return {
        candidates: result.results.map((item) => {
          const candidate = toCandidate(item, mediaType);
          if (!candidate) throw new Error("invalid-tmdb-response");
          return candidate;
        }),
        incomplete: (result.total_pages ?? 0) > 1,
      };
    },
  };
}

export function createTmdbProvider(mediaType: TmdbMediaType): MediaProvider {
  return {
    code: "tmdb",
    mediaTypes: [mediaType],
    async searchTitleCandidates(input, options) {
      const accessToken = options.providerCredentials?.tmdb?.accessToken?.trim();
      const query = normalizeSearchQuery(input);

      if (!accessToken || !query) {
        return [];
      }

      const client = createTmdbClient({ accessToken, mediaType });
      const data = await client.searchTitles(query);
      const candidates: MediaTitleCandidate[] = [];

      for (const item of (data?.results ?? []).slice(0, options.candidateLimit)) {
        if (!item.id) {
          continue;
        }

        const title = getTmdbTitle(item, query);
        const posterPath = item.poster_path ?? null;

        candidates.push({
          id: `${client.tmdbType}:${item.id}`,
          provider: "tmdb",
          externalId: String(item.id),
          mediaType,
          title,
          originalTitle: getTmdbOriginalTitle(item, title),
          description: item.overview ?? null,
          coverUrl: posterPath ? client.posterUrl(posterPath) : null,
          sourcePageUrl: client.sourcePageUrl(item.id),
          releaseYear: getTmdbYear(item),
          confidence: item.popularity,
        });
      }

      return candidates.slice(0, options.candidateLimit);
    },
    async getTitleMetadata(input, options) {
      const accessToken = options.providerCredentials?.tmdb?.accessToken?.trim();
      const id = Number(input.externalId);

      if (!accessToken || !Number.isInteger(id) || id <= 0) {
        return null;
      }

      const client = createTmdbClient({ accessToken, mediaType });
      const details = await client.searchMetadata(id);

      if (mediaType === "film") {
        const movieDetails = details as TmdbMovieDetailsResponse;
        const genreReferences = getProviderGenreReferences(movieDetails.genres);

        return {
          provider: "tmdb",
          externalId: input.externalId,
          sourceUrl: client.sourcePageUrl(id),
          facts: {
            runtimeMinutes: movieDetails.runtime ?? null,
            genres: getTmdbNames(movieDetails.genres),
            ...(genreReferences.length > 0 ? { genreReferences } : {}),
            productionCountries: getTmdbProductionCountries(movieDetails.production_countries),
            originalLanguage: movieDetails.original_language ?? null,
          },
        };
      }

      const seriesDetails = details as TmdbSeriesDetailsResponse;
      const genreReferences = getProviderGenreReferences(seriesDetails.genres);
      const averageEpisodeRuntimeMinutes = getTmdbAverageEpisodeRuntimeMinutes(seriesDetails);

      return {
        provider: "tmdb",
        externalId: input.externalId,
        sourceUrl: client.sourcePageUrl(id),
        ...(mediaType === "series" && Array.isArray(seriesDetails.seasons) ? { parts: mapTmdbSeasons(seriesDetails.seasons) } : {}),
        facts: {
          seasonCount: seriesDetails.number_of_seasons ?? null,
          episodeCount: seriesDetails.number_of_episodes ?? null,
          averageEpisodeRuntimeMinutes,
          genres: getTmdbNames(seriesDetails.genres),
          ...(genreReferences.length > 0 ? { genreReferences } : {}),
          networks: getTmdbNames(seriesDetails.networks),
          firstAirYear: getFirstYear(seriesDetails.first_air_date) ?? null,
          lastAirYear: getFirstYear(seriesDetails.last_air_date) ?? null,
        },
      };
    },
    async getCoverCandidatesByTitleSource(input, options) {
      const accessToken = options.providerCredentials?.tmdb?.accessToken?.trim();
      const id = Number(input.titleSource?.externalId);
      if (!accessToken || !Number.isInteger(id) || id <= 0) return [];
      const client = createTmdbClient({ accessToken, mediaType });
      const images = await client.searchImages(id, null);
      return sortTmdbPosters(images?.posters ?? [], null)
        .filter((poster) => poster.file_path)
        .slice(0, options.candidateLimit)
        .map((poster) => ({
          id: `${client.tmdbType}:${id}:${poster.file_path}`,
          provider: "tmdb",
          title: input.title,
          imageUrl: client.posterUrl(poster.file_path!),
          sourcePageUrl: client.sourcePageUrl(id),
          width: poster.width,
          height: poster.height,
          year: input.releaseYear ?? undefined,
          confidence: poster.vote_average,
        }) satisfies CoverCandidate);
    },
    async searchCoverCandidates(input, options) {
      const accessToken = options.providerCredentials?.tmdb?.accessToken?.trim();
      const query = normalizeSearchQuery(input);

      if (!accessToken || !query) {
        return [];
      }

      const clients =
        mediaType === "anime"
          ? [
              createTmdbClient({ accessToken, mediaType: "series" }),
              createTmdbClient({ accessToken, mediaType: "film" }),
            ]
          : [createTmdbClient({ accessToken, mediaType })];

      async function searchClientCandidates(
        client: ReturnType<typeof createTmdbClient>,
        tolerateImageErrors: boolean,
      ) {
        const data = await client.searchTitles(query, input.releaseYear);
        const searchResults = (data?.results ?? [])
          .filter((item) => item.id)
          .slice(0, options.tmdbResultScanLimit);
        const candidateRequests = searchResults.map(async (item) => {
          const title = getTmdbTitle(item, query);
          const year = getTmdbYear(item) ?? undefined;
          const images = await client.searchImages(item.id!, item.original_language);
          const posters = sortTmdbPosters(images?.posters ?? [], item.original_language).filter(
            (poster) => poster.file_path,
          );
          const selectedPosters =
            posters.length > 0
              ? posters
              : item.poster_path
                ? [{ file_path: item.poster_path }]
                : [];

          return selectedPosters.slice(0, options.candidateLimit).map(
            (poster) =>
              ({
                id: `${client.tmdbType}:${item.id}:${poster.file_path}`,
                provider: "tmdb",
                title,
                imageUrl: client.posterUrl(poster.file_path!),
                sourcePageUrl: client.sourcePageUrl(item.id!),
                width: poster.width,
                height: poster.height,
                year,
                confidence: poster.vote_average ?? item.popularity,
              }) satisfies CoverCandidate,
          );
        });

        if (!tolerateImageErrors) {
          return (await Promise.all(candidateRequests)).flat();
        }

        const imageResults = await Promise.allSettled(candidateRequests);
        const candidates = imageResults.flatMap((result, index) => {
          if (result.status === "fulfilled") {
            return result.value;
          }

          const item = searchResults[index];

          if (!item?.poster_path) {
            return [];
          }

          return [{
            id: `${client.tmdbType}:${item.id}:${item.poster_path}`,
            provider: "tmdb" as const,
            title: getTmdbTitle(item, query),
            imageUrl: client.posterUrl(item.poster_path),
            sourcePageUrl: client.sourcePageUrl(item.id!),
            year: getTmdbYear(item) ?? undefined,
            confidence: item.popularity,
          }];
        });

        if (
          imageResults.length > 0 &&
          imageResults.every((result) => result.status === "rejected") &&
          candidates.length === 0
        ) {
          throw new Error("TMDB image search is unavailable.");
        }

        return candidates;
      }

      if (mediaType !== "anime") {
        return (await searchClientCandidates(clients[0], false)).slice(
          0,
          options.candidateLimit,
        );
      }

      const clientResults = await Promise.allSettled(
        clients.map((client) => searchClientCandidates(client, true)),
      );

      if (clientResults.every((result) => result.status === "rejected")) {
        throw new Error("TMDB anime search is unavailable.");
      }

      const candidateLists = clientResults.map((result) =>
        result.status === "fulfilled" ? result.value : [],
      );
      const candidates: CoverCandidate[] = [];

      for (
        let candidateIndex = 0;
        candidates.length < options.candidateLimit &&
        candidateLists.some((candidateList) => candidateIndex < candidateList.length);
        candidateIndex += 1
      ) {
        for (const candidateList of candidateLists) {
          const candidate = candidateList[candidateIndex];

          if (candidate && candidates.length < options.candidateLimit) {
            candidates.push(candidate);
          }
        }
      }

      return candidates;
    },
  };
}

export function mapTmdbSeasons(seasons: NonNullable<TmdbSeriesDetailsResponse["seasons"]>): import("@/lib/covers/types").ProviderTitlePart[] {
  const seenNumbers = new Set<number>();
  const seenIds = new Set<number>();
  return seasons.flatMap((season) => {
    const number = season.season_number;
    const id = season.id;
    if (!Number.isSafeInteger(number) || number! <= 0 || !Number.isSafeInteger(id) || id! <= 0
      || seenNumbers.has(number!) || seenIds.has(id!)) return [];
    seenNumbers.add(number!);
    seenIds.add(id!);
    const rawDate = season.air_date ?? "";
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(`${rawDate}T00:00:00Z`) : null;
    const airDate = parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === rawDate ? rawDate : null;
    // Metadata is requested in ru-RU; ignore a blank or Latin-only fallback.
    const overview = typeof season.overview === "string" ? season.overview.trim() : "";
    const description = /[А-Яа-яЁё]/.test(overview) ? overview : undefined;
    return [{ type: "season" as const, number: number!, externalId: String(id),
      ...(description ? { description } : {}),
      name: season.name?.trim() || null, airDate, year: airDate ? Number(airDate.slice(0, 4)) : null,
      episodeCount: Number.isSafeInteger(season.episode_count) && season.episode_count! >= 0 ? season.episode_count! : null,
      posterSourceUrl: season.poster_path?.startsWith("/") ? `https://image.tmdb.org/t/p/w500${season.poster_path}` : null,
      sortOrder: number! }];
  });
}
