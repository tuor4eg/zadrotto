import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createKinopoiskImportProvider, parseKinopoiskProfile } from "../src/lib/collection-import/kinopoisk";
import { KinopoiskRequestError } from "../src/lib/collection-import/kinopoisk/http";
import { parseVotesPage } from "../src/lib/collection-import/kinopoisk/parse";
import { parseCanonicalVotesRedirect, parseKinopoiskProfileAlias } from "../src/lib/collection-import/kinopoisk/urls";

const votes = readFileSync(new URL("./fixtures/kinopoisk/votes.html", import.meta.url), "utf8");
const empty = readFileSync(new URL("./fixtures/kinopoisk/empty.html", import.meta.url), "utf8");
const userId = "19439673";

test("распознаёт именную ссылку и принимает числовой редирект только от Кинопоиска", () => {
  const votesUrl = new URL("https://www.kinopoisk.ru/user/kalian/votes/");
  assert.equal(parseKinopoiskProfileAlias(votesUrl.href), "kalian");
  assert.equal(parseKinopoiskProfileAlias("https://kinopoisk.ru/user/kalian/"), "kalian");
  assert.equal(parseKinopoiskProfileAlias("https://www.kinopoisk.ru/user/24905/"), undefined);
  assert.equal(parseKinopoiskProfileAlias("https://www.kinopoisk.ru/user/kalian/friends/"), undefined);
  assert.equal(parseKinopoiskProfileAlias("https://www.kinopoisk.ru.evil/user/kalian/"), undefined);
  assert.equal(parseCanonicalVotesRedirect("/user/24905/votes/", votesUrl), "24905");
  assert.equal(parseCanonicalVotesRedirect("https://kinopoisk.ru/user/24905/votes/", votesUrl), "24905");
  assert.equal(parseCanonicalVotesRedirect("//example.org/user/24905/votes/", votesUrl), undefined);
  assert.equal(parseCanonicalVotesRedirect("/user/kalian/votes/", votesUrl), undefined);
});

test("принимает ID и ссылки Кинопоиска, отклоняет посторонние URL", () => {
  assert.equal(parseKinopoiskProfile(userId), userId);
  assert.equal(parseKinopoiskProfile(`https://kinopoisk.ru/user/${userId}/votes/`), userId);
  for (const input of ["0", "1.5", "https://www.kinopoisk.ru.evil/user/1", "https://x@www.kinopoisk.ru/user/1",
    "https://www.kinopoisk.ru:444/user/1", "https://127.0.0.1/user/1"]) {
    assert.equal(parseKinopoiskProfile(input), undefined);
  }
});

test("извлекает личную оценку, календарную дату и достоверный тип записи", () => {
  const result = parseVotesPage(votes, userId, 1);
  assert.ok(result.ok);
  assert.deepEqual(result.entries, [
    {
      externalId: "42", title: "Название & подзаголовок", originalTitle: "Original Title", releaseYear: 2012,
      rating: { value: 9, min: 1, max: 10 }, ratedAt: "2026-12-02T14:29:00",
    },
    { externalId: "57", title: "Сериал", releaseYear: 2024, mediaType: "series" },
  ]);
  assert.equal(result.validRatings, 1);
  assert.equal(result.unratedRows, 1);
  assert.deepEqual(result.errors, []);
});

test("диагностирует ошибочную оценку и невозможную дату", () => {
  const result = parseVotesPage(votes.replace(">9<", ">11<").replace("02.12.2026", "31.11.2026"), userId, 1);
  assert.ok(result.ok);
  assert.equal(result.entries[0].rating, undefined);
  assert.equal(result.entries[0].ratedAt, undefined);
  assert.deepEqual(result.errors.map(({ row, message }) => [row, message]), [
    [1, "Некорректная дата оценки"], [1, "Некорректная личная оценка"],
  ]);
});

test("различает пустой список, закрытый профиль, CAPTCHA, вход и неизвестную структуру", () => {
  const result = parseVotesPage(empty, userId, 1);
  assert.ok(result.ok);
  assert.equal(result.total, 0);
  assert.deepEqual(parseVotesPage(empty, userId, 2), { ok: false, error: "unexpected_structure" });
  assert.deepEqual(parseVotesPage(empty, "1", 1), { ok: false, error: "unexpected_structure" });
  for (const [html, error] of [
    ["<p>Профиль пользователя закрыт</p>", "private_profile"],
    ['<form action="/checkcaptcha"></form>', "captcha"],
    ["<p>Требуется авторизация</p>", "authorization_required"],
    ['<div class="profileFilmsList"></div>', "unexpected_structure"],
  ]) {
    assert.deepEqual(parseVotesPage(html, userId, 1), { ok: false, error });
  }
});

const firstPage = votes.replaceAll("1—2 из 2", "1—2 из 4");
const secondPage = votes.replaceAll("1—2 из 2", "3—4 из 4").replace("/42/", "/43/").replace("/57/", "/58/");

test("читает страницы по диапазонам ответа независимо от количества строк", async () => {
  const provider = createKinopoiskImportProvider(() => async (_, page) => ({
    html: page === 1 ? firstPage : secondPage, status: 200,
  }));
  const result = await provider.fetchCollection(userId);
  assert.ok(result.ok);
  assert.equal(result.diagnostics.pages, 2);
  assert.deepEqual(result.entries.map(({ externalId }) => externalId), ["42", "57", "43", "58"]);
});

test("возвращает только диагностику при дубле, разрыве диапазона или повреждённой записи", async () => {
  for (const html of [
    secondPage.replace("/43/", "/42/"),
    secondPage.replaceAll("3—4 из 4", "4—5 из 5"),
    secondPage.replace("/43/", "/broken/"),
  ]) {
    const provider = createKinopoiskImportProvider(() => async (_, page) => ({
      html: page === 1 ? firstPage : html, status: 200,
    }));
    const result = await provider.fetchCollection(userId);
    assert.ok(!result.ok);
    assert.equal(result.error, "incomplete_collection");
    assert.equal("entries" in result, false);
    assert.ok(result.diagnostics.parseErrors.length);
  }
});

test("сохраняет диагностику при сетевой ошибке после первой страницы", async () => {
  const provider = createKinopoiskImportProvider(() => async (_, page) => {
    if (page === 2) throw new KinopoiskRequestError("network_error");
    return { html: firstPage, status: 200 };
  });
  const result = await provider.fetchCollection(userId);
  assert.ok(!result.ok);
  assert.equal(result.error, "network_error");
  assert.equal(result.diagnostics.pages, 1);
  assert.equal("entries" in result, false);
});
