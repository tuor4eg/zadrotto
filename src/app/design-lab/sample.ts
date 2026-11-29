import type { MediaItemTileItem } from "@/app/media-item-tile";

import halfLifeCover from "./covers/half-life.webp";
import matrixCover from "./covers/matrix.webp";
import duneCover from "./covers/dune.webp";
import spiritedAwayCover from "./covers/spirited-away.webp";
import portalCover from "./covers/portal-2.webp";

export type LabEntry = MediaItemTileItem & {
  originalTitle: string;
  genres: readonly string[];
  tags: readonly string[];
  summary: string;
  personalScore: number | null;
  status: string;
  source: string;
};

export const mediaTypes = [
  { code: "game", name: "Игра", description: null },
  { code: "film", name: "Фильм", description: null },
  { code: "book", name: "Книга", description: null },
  { code: "anime", name: "Аниме", description: null },
];

// Real works and cover artwork. Ratings, tags, personal activity and the review are lab fixtures.
export const entries: readonly LabEntry[] = [
  {
    id: 1, code: "half-life", title: "Half-Life", originalTitle: "Half-Life",
    mediaType: "game", mediaCarrierCode: "pc/win9x", releaseYear: 1998,
    coverUrl: halfLifeCover.src,
    source: "https://store.steampowered.com/app/70/HalfLife/",
    genres: ["Шутер", "Научная фантастика"], tags: ["ПК", "девяностые"],
    averageScore: 92, ratingsCount: 48, personalScore: 100, status: "Пройдено",
    summary: "Эксперимент в исследовательском комплексе «Чёрная Меза» превращает рабочий день Гордона Фримена в борьбу за выживание.",
  },
  {
    id: 2, code: "the-matrix", title: "Матрица", originalTitle: "The Matrix",
    mediaType: "film", mediaCarrierCode: "vhs", releaseYear: 1999,
    coverUrl: matrixCover.src,
    source: "https://www.themoviedb.org/movie/603-the-matrix",
    genres: ["Фантастика", "Боевик"], tags: ["киберпанк", "девяностые"],
    averageScore: 89, ratingsCount: 64, personalScore: 90, status: "Просмотрено",
    summary: "Хакер Нео узнаёт, что привычный мир — симуляция, и встречает людей, которые ей сопротивляются.",
  },
  {
    id: 3, code: "dune", title: "Дюна", originalTitle: "Dune",
    mediaType: "book", mediaCarrierCode: "book", releaseYear: 1965,
    coverUrl: duneCover.src,
    source: "https://openlibrary.org/isbn/9780441172719",
    genres: ["Научная фантастика", "Роман"], tags: ["Арракис", "классика"],
    averageScore: 86, ratingsCount: 32, personalScore: null, status: "Хочу прочитать",
    summary: "Дом Атрейдес получает во владение пустынный Арракис, единственный источник вещества, от которого зависит империя.",
  },
  {
    id: 4, code: "spirited-away", title: "Унесённые призраками", originalTitle: "千と千尋の神隠し",
    mediaType: "anime", mediaCarrierCode: "anime", releaseYear: 2001,
    coverUrl: spiritedAwayCover.src,
    source: "https://www.themoviedb.org/movie/129",
    genres: ["Фэнтези", "Приключения"], tags: ["Ghibli", "духи"],
    averageScore: 94, ratingsCount: 57, personalScore: 100, status: "Просмотрено",
    summary: "Тихиро попадает в мир духов и устраивается работать в купальне, чтобы спасти родителей.",
  },
  {
    id: 5, code: "portal-2", title: "Portal 2", originalTitle: "Portal 2",
    mediaType: "game", mediaCarrierCode: "pc/steam", releaseYear: 2011,
    coverUrl: portalCover.src,
    source: "https://store.steampowered.com/app/620/Portal_2/",
    genres: ["Головоломка", "Научная фантастика"], tags: ["ПК", "кооператив"],
    averageScore: 91, ratingsCount: 41, personalScore: null, status: "Хочу пройти",
    summary: "Челл возвращается в лаборатории Aperture и проходит новые испытания с портальной пушкой.",
  },
];

export const review = {
  title: "Чёрная Меза без монтажных склеек",
  author: "Анна Ветрова",
  excerpt: "Half-Life начинается с поездки на работу. Пока вагон ползёт мимо лабораторий, успеваешь поверить, что комплекс существует и без тебя. Поэтому авария ощущается как поломка знакомого места, а не как начало очередного уровня.",
};

export const events = [
  { entry: entries[0], author: "Анна Ветрова", action: "опубликовала рецензию", time: "12:40" },
  { entry: entries[1], author: "Илья Ким", action: "оценил запись", time: "11:15", score: 90 },
  { entry: entries[2], author: "Маша Левина", action: "добавила в желаемое", time: "10:05" },
];
