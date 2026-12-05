import { load } from "cheerio";

import type { CollectionImportError, CollectionImportDiagnostics, ImportedCollectionEntry } from "../types";

import { KINOPOISK_ORIGIN, parseUrl } from "./urls";

function clean(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function parseVoteDate(value: string) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})(?:, (\d{2}):(\d{2}))?$/.exec(value);
  if (!match) return undefined;
  const [, day, month, year, hour, minute] = match;
  const date = `${year}-${month}-${day}`;
  const instant = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== date) return undefined;
  if (!hour) return date;
  if (Number(hour) > 23 || Number(minute) > 59) return undefined;
  return `${date}T${hour}:${minute}:00`;
}

function parseWorkLink(href: string) {
  const url = parseUrl(href, KINOPOISK_ORIGIN);
  if (!url || url.origin !== KINOPOISK_ORIGIN || url.username || url.password) return undefined;
  return /^\/(film|series)\/([1-9]\d*)\/?$/.exec(url.pathname) ?? undefined;
}

export function parseVotesPage(html: string, userId: string, page: number) {
  const $ = load(html);
  const failure = (error: CollectionImportError) => ({ ok: false, error }) as const;
  const list = $(".profileFilmsList");
  const heading = clean($("title, h1").text());
  if ($('form[action*="checkcaptcha"], #captcha, .CheckboxCaptcha, .SmartCaptcha').length
    || /Подтвердите, что вы не робот|Вы не робот\?/i.test(heading)) return failure("captcha");

  if (!list.length) {
    const body = clean($("body").clone().find("script, style").remove().end().text());
    if (/профиль (?:пользователя )?закрыт|пользователь закрыл (?:свой )?профиль|владелец профиля скрыл (?:свои )?оценки/i.test(body)) {
      return failure("private_profile");
    }
    if ($('form[action*="passport.yandex.ru"]').length
      || /Войдите, чтобы (?:просмотреть|посмотреть)|Требуется авторизация/i.test(body)) return failure("authorization_required");

    const filter = $("#list #f_filtr");
    if (page === 1 && filter.find('input[name="user"]').val() === userId
      && filter.find('input[name="votes"]').val() === "list"
      && clean(filter.parent().text()).includes("Ни одной записи не найдено. Попробуйте изменить условия фильтра")) {
      return { ok: true, entries: [], start: 0, end: 0, total: 0, rows: 0, validRatings: 0, unratedRows: 0, errors: [] } as const;
    }
  }

  if (list.length !== 1) return failure("unexpected_structure");
  const rows = list.find(".item");
  const ranges = list.closest("#list").find(".navigator .pagesFromTo").toArray().map((node) => clean($(node).text()));
  const range = /^(\d[\d ]*)\s*[—–-]\s*(\d[\d ]*)\s+из\s+(\d[\d ]*)$/.exec(ranges[0] ?? "");
  if (!range || ranges.some((value) => value !== ranges[0])) return failure("unexpected_structure");
  const [start, end, total] = range.slice(1).map((value) => Number(value.replaceAll(" ", "")));
  if (![start, end, total].every(Number.isSafeInteger) || start < 1 || end > total
    || end < start || end - start + 1 !== rows.length) return failure("incomplete_collection");

  const entries: ImportedCollectionEntry[] = [];
  const errors: CollectionImportDiagnostics["parseErrors"] = [];
  let validRatings = 0;
  let unratedRows = 0;
  rows.each((index, row) => {
    const report = (message: string) => errors.push({ page, row: index + 1, message });
    const item = $(row);
    const link = item.find(".nameRus a");
    const work = parseWorkLink(link.attr("href") ?? "");
    const fullTitle = clean(link.text());
    const suffix = /\s+\((?:(сериал|мини-сериал),\s*)?(\d{4})(?:\s*[-–—]\s*(?:\d{4}|\.{3}|…))?\)$/i.exec(fullTitle);
    const title = suffix ? fullTitle.slice(0, suffix.index) : fullTitle;
    const vote = clean(item.find(".vote").text());
    const date = clean(item.find(".date").text());
    const ratedAt = date ? parseVoteDate(date) : undefined;
    if (date && !ratedAt) report("Некорректная дата оценки");
    const validVote = /^(?:[1-9]|10)$/.test(vote);
    if (vote && !validVote) report("Некорректная личная оценка");
    else if (vote) validRatings++;
    else unratedRows++;

    if (!work || link.length !== 1 || !title) {
      report("Отсутствует название или корректная ссылка на произведение");
      return;
    }
    const originalTitle = clean(item.find(".nameEng").text());
    entries.push({
      externalId: work[2],
      title,
      ...(originalTitle && { originalTitle }),
      ...(suffix && { releaseYear: Number(suffix[2]) }),
      ...((suffix?.[1] || work[1] === "series") && { mediaType: "series" }),
      ...(validVote && { rating: { value: Number(vote), min: 1, max: 10 } }),
      ...(ratedAt && { ratedAt }),
    });
  });
  return { ok: true, entries, start, end, total, rows: rows.length, validRatings, unratedRows, errors } as const;
}
