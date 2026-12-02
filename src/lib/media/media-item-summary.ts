import {
  formatAuthorsFact,
  formatFactList,
  getDateFactYear,
  getStringListFact,
} from "@/lib/media/metadata-facts";
import type { MediaItemGenre } from "@/lib/media/genres";
import { parseMangaVolumeCount } from "@/lib/media/manga-facts";

type MediaItemSummaryInput = {
  mediaType: string;
  mediaTypeLabel: string;
  metadataFacts?: Record<string, unknown> | null;
  genres?: readonly MediaItemGenre[];
  writerCreators?: readonly { name: string }[];
  releaseYear: number | null;
};

function getPositiveIntegerFact(
  facts: Record<string, unknown> | null | undefined,
  key: string,
) {
  const value = facts?.[key];

  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function getNonEmptyStringFact(
  facts: Record<string, unknown> | null | undefined,
  key: string,
) {
  const value = facts?.[key];

  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function getArchiveMediaItemInfoLabels(item: MediaItemSummaryInput) {
  const [, year, ...details] = getMediaItemSummaryParts(item);
  const robloxDetails = item.mediaType === "roblox"
    ? [
        item.releaseYear ? null : getDateFactYear(item.metadataFacts, "createdAt"),
      ].filter((value): value is string => Boolean(value))
    : [];

  return [year, ...details, ...robloxDetails].filter(
    (value): value is string => Boolean(value),
  );
}

export function formatPluralCount(value: number, labels: { one: string; few: string; many: string }) {
  const plural = new Intl.PluralRules("ru-RU").select(value);
  const label = plural === "one" ? labels.one : plural === "few" ? labels.few : labels.many;

  return `${value} ${label}`;
}

function formatAirYears(firstAirYear: number | null, lastAirYear: number | null) {
  if (firstAirYear && lastAirYear) {
    return firstAirYear === lastAirYear ? String(firstAirYear) : `${firstAirYear}-${lastAirYear}`;
  }

  if (firstAirYear) return `с ${firstAirYear}`;
  if (lastAirYear) return `до ${lastAirYear}`;
  return null;
}

export function getMediaItemSummaryParts(item: MediaItemSummaryInput) {
  const facts = item.metadataFacts;
  const genreNames = (item.genres ?? []).map((genre) => genre.name);
  let year =
    item.mediaType === "series"
      ? formatAirYears(
          getPositiveIntegerFact(facts, "firstAirYear"),
          getPositiveIntegerFact(facts, "lastAirYear"),
        ) ?? (item.releaseYear ? String(item.releaseYear) : null)
      : item.releaseYear
        ? String(item.releaseYear)
        : null;
  if (item.mediaType === "music" && facts?.artistType === "Group") {
    const firstYear = year ?? getDateFactYear(facts, "beginDate");
    const lastYear = getDateFactYear(facts, "endDate");
    year = lastYear ? (firstYear ? `${firstYear}–${lastYear}` : `до ${lastYear}`) : firstYear;
  }
  let details: string[] = [];

  if (item.mediaType === "film") {
    const runtime = getPositiveIntegerFact(facts, "runtimeMinutes");
    const productionCompanies = getStringListFact(facts, "productionCompanies");
    details = [
      runtime ? `${runtime} мин.` : null,
      genreNames.length > 0 ? genreNames.join(", ") : null,
      productionCompanies.length > 0 ? productionCompanies.join(", ") : null,
    ].filter((value): value is string => Boolean(value));
  } else if (item.mediaType === "game") {
    const developers = getStringListFact(facts, "developers");
    details = [
      developers.length > 0 ? formatFactList(developers) : null,
      genreNames.length > 0 ? genreNames.join(", ") : null,
    ].filter((value): value is string => Boolean(value));
  } else if (item.mediaType === "book") {
    const names = (item.writerCreators ?? []).map((creator) => creator.name);
    details = names.length ? [formatFactList(names)] : [];
  } else if (item.mediaType === "manga") {
    // Older saved metadata has only the provider's publication status.
    const issues = getPositiveIntegerFact(facts, "issueCount") ?? parseMangaVolumeCount(facts?.status);
    details = [
      issues ? formatPluralCount(issues, { one: "выпуск", few: "выпуска", many: "выпусков" }) : null,
      facts?.completed === true ? "Завершено" : null,
    ].filter((value): value is string => Boolean(value));
  } else if (item.mediaType === "comic") {
    const authors = formatAuthorsFact(facts);
    const issues = getPositiveIntegerFact(facts, "issueCount");
    const publisher = getNonEmptyStringFact(facts, "publisher");
    details = [
      authors,
      issues
        ? formatPluralCount(issues, { one: "выпуск", few: "выпуска", many: "выпусков" })
        : null,
      publisher,
    ].filter((value): value is string => Boolean(value));
  } else if (item.mediaType === "music") {
    const albums = getPositiveIntegerFact(facts, "albumCount");
    details = albums ? [formatPluralCount(albums, facts?.musicBrainzWork === true
      ? { one: "релиз", few: "релиза", many: "релизов" }
      : { one: "альбом", few: "альбома", many: "альбомов" })] : [];
  } else if (item.mediaType === "series") {
    const seasons = getPositiveIntegerFact(facts, "seasonCount");
    const episodes = getPositiveIntegerFact(facts, "episodeCount");
    const runtime = getPositiveIntegerFact(facts, "averageEpisodeRuntimeMinutes");
    const networks = getStringListFact(facts, "networks");
    details = [
      seasons
        ? formatPluralCount(seasons, { one: "сезон", few: "сезона", many: "сезонов" })
        : null,
      episodes
        ? formatPluralCount(episodes, { one: "серия", few: "серии", many: "серий" })
        : null,
      runtime ? `${runtime} мин./серия` : null,
      genreNames.length > 0 ? genreNames.join(", ") : null,
      networks.length > 0 ? networks.join(", ") : null,
    ].filter((value): value is string => Boolean(value));
  } else if (item.mediaType === "anime") {
    const animeType = getNonEmptyStringFact(facts, "animeType");
    const isMovie = animeType?.toUpperCase() === "MOVIE";
    const episodes = getPositiveIntegerFact(facts, "episodeCount");
    const runtime = getPositiveIntegerFact(facts, "averageEpisodeRuntimeMinutes");
    const studios = getStringListFact(facts, "studios");
    details = [
      animeType,
      isMovie
        ? runtime
          ? `${runtime} мин.`
          : null
        : episodes
          ? formatPluralCount(episodes, { one: "серия", few: "серии", many: "серий" })
          : null,
      studios.length > 0 ? studios.join(", ") : null,
      genreNames.length > 0 ? genreNames.join(", ") : null,
    ].filter((value): value is string => Boolean(value));
  }

  return [item.mediaTypeLabel, year, ...details].filter(
    (value): value is string => Boolean(value),
  );
}

export function formatMediaItemSummary(item: MediaItemSummaryInput) {
  return getMediaItemSummaryParts(item).join(" · ");
}
