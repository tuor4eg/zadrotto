# Гикотека — MusicBrainz: справочник и контракт гибридного провайдера

Актуальность: 29.11.2026. Документ предназначен для Codex как техническое задание на интеграцию существующего каталога, а не на создание новой базы. Источники схемы: `build_artists.sql`, `build_releases.sql` из `musicbrainz-v3-sources.tar.gz`, фактическая инспекция восстановленной БД и логи тестов. SQL ниже — параметризованные шаблоны для реализации; новые шаблоны не исполнялись на реальной БД.

## 1. Принятые решения

- Один логический провайдер `musicbrainz`, два внутренних адаптера (PostgreSQL и HTTP API), простой маршрутизатор. Остальной код не знает источник конкретного ответа. Не регистрировать их как два независимых внешних каталога.
- Отдельная БД `musicbrainz`, только чтение из приложения. Локально контейнер `postgres_test` (PostgreSQL 18); параметры подключения на VPS пока не подтверждены. Использовать отдельный пул и секрет подключения (например `MUSICBRAINZ_DATABASE_URL`), роль с CONNECT, USAGE на public и SELECT на таблицы, без прав записи и DDL. Не добавлять эту схему в миграции основной БД Гикотеки. Не создавать межбазовые FK.
- Финальный дамп `~/Downloads/musicbrainz/musicbrainz_final.dump`, custom format, 1,3 ГиБ; SHA256 рядом. Рабочая БД 5006 МБ, 13 таблиц, 25 индексов, `pg_trgm` 1.6. Дамп v2 проверен восстановлением; финальный дамп проверен по SHA256 и оглавлению, отдельное восстановление предстоит на VPS. v3 удалена. Не восстанавливать v3 и не добавлять глобальный каталог треков/works.
- Использовать существующие механизмы провайдеров, модерации, импорта, хранения обложек и оценки Гикотеки. Исполнитель — тайтл, альбом — часть исполнителя, песня — часть альбома (концепция проекта, точную модель сверить с кодом). Не создавать новую параллельную систему пользовательских оценок. Не импортировать внешние рейтинги.
- После добавления исполнителя фоновая задача одним SQL-запросом получает дискографию; получение треклиста — отдельная задача на издание, один HTTP-запрос на альбом. Не блокировать пользовательскую операцию. При добавлении только альбома не требовать предварительной загрузки всей дискографии. Автоматическое наполнение по умолчанию ограничить основными официальными альбомами; остальные доступны для явного импорта. Это рекомендуемая политика первой версии, а не ограничение данных.
- Не запускать рекурсивный импорт участников групп или всех соавторов. Сохранить внешние идентификаторы, чтобы можно было позднее связать карточки. Обновление метаданных не должно затирать пользовательские данные и редакционные правки.

## 2. Схема БД (фактическая)

Все таблицы в `public`. UUID — публичный MusicBrainz ID (MBID), не внутренний integer ID исходной БД. `PK` ниже — физический первичный ключ; остальные связи логические, не объявлены FK. Большинство колонок созданы через CTAS, поэтому не считать их NOT NULL без проверки; массивы могут быть NULL (в частности formats), частичные даты — text `YYYY`, `YYYY-MM`, `YYYY-MM-DD` либо NULL, не приводить безусловно к DATE. Строки типов и статусов английские. Внешние данные могут быть неполными.

| Таблица | Колонки (имя: тип) | Строк в v2 |
|---|---|---:|
| `artists` | `id:uuid PK`, `name:text`, `sort_name:text`, `artist_type:text`, `country:text`, `disambiguation:text`, `begin_date:text`, `end_date:text`, `ended:boolean`, `link_count:integer`, `alias_count:integer`, `album_count:integer`, `ep_count:integer`, `single_count:integer`, `has_wikidata:boolean` | 3054886 |
| `artist_aliases` | `artist_id:uuid`, `name:text`, `locale:text`, `alias_type:integer`, `is_primary:boolean` | 556001 |
| `artist_links` | `artist_id:uuid`, `link_type:text`, `url:text` | 6673144 |
| `artist_redirects` | `old_id:uuid PK`, `new_id:uuid` | 91549 |
| `artist_relations` | `source_artist_id:uuid`, `target_artist_id:uuid`, `relation_type:text`, `begin_date:text`, `end_date:text`, `ended:boolean`, `attributes:text[]` | 771294 |
| `artist_genres` | `artist_id:uuid`, `genre_id:uuid`, PK обоих | 488746 |
| `genres` | `id:uuid PK`, `name:text` | 2227 |
| `release_groups` | `id:uuid PK`, `name:text`, `artist_credit:text`, `primary_type:text`, `secondary_types:text[]`, `disambiguation:text`, `first_release_date:text`, `release_count:integer`, `has_official_release:boolean`, `statuses:text[]` | 4673431 |
| `release_group_artists` | `release_group_id:uuid`, `artist_id:uuid`, `position:integer`, `credited_name:text`, `join_phrase:text` | 5541489 |
| `release_group_aliases` | `release_group_id:uuid`, `name:text`, `locale:text`, `alias_type:integer`, `is_primary:boolean` | 74609 |
| `release_group_details` | `release_group_id:uuid PK`, `release_mbid:uuid`, `release_status:text`, `release_date:text`, `track_count:integer`, `medium_count:integer`, `formats:text[]`, `cover_release_mbid:uuid`, `cover_id:bigint` | 4673431 |
| `release_group_genres` | `release_group_id:uuid`, `genre_id:uuid`, PK обоих | 4623796 |
| `release_group_redirects` | `old_id:uuid PK`, `new_id:uuid` | 235866 |

### Семантика

- `artists.country` — ISO 3166-1 alpha-2, если область исполнителя сопоставилась напрямую со страной; NULL не значит, что страна неизвестна MusicBrainz вообще. `artist_type` — тип сущности (например Person, Group). `disambiguation` — комментарий для различения одноимённых сущностей. `sort_name` — исходное имя для сортировки, не русская локализация.
- `album_count`, `ep_count`, `single_count` считаются только по официальным группам релизов без вторичных типов; это не вся дискография. `link_count`, `alias_count`, `release_count` — прокси известности/полноты, не популярность и не рейтинг. `has_wikidata` — наличие соответствующей ссылки.
- Алиасы не гарантируют русский вариант. `locale` может быть NULL; `alias_type` — integer из оригинальной схемы, справочник типов не импортирован; не выдумывать расшифровку. Для отображения предпочесть подходящий locale и primary, затем основное имя; не заменять имена автоматически без принятой политики локализации проекта.
- `release_groups` — логические альбомы, EP, синглы и прочие группы релизов, не отдельные издания. `artist_credit` — готовая строка отображения, не ключ связи. `release_group_artists.position` сохраняет порядок credits, `credited_name` может отличаться от основного имени, `join_phrase` — разделитель. Один релиз может иметь нескольких исполнителей. Не дублировать тайтл при импорте разных исполнителей.
- `primary_type` может быть NULL. `secondary_types` включает Live, Compilation, Soundtrack и др.; не считать все записи с `primary_type='Album'` студийными. `has_official_release` означает наличие хотя бы одного официального издания. `statuses` — множество статусов всех изданий. `first_release_date` — дата группы релизов из исходных метаданных.
- `release_group_details` — один выбранный release на группу, а не все издания. Выбор: Official прежде NULL и прочих, наличие треков, ранний известный год, наличие обложки, полнота даты, месяц/день, внутренний ID. Поэтому это эвристика, не гарантия оригинального издания. `release_mbid` — ID для API треклиста; `release_date` относится к этому изданию. `track_count` — сумма track_count носителей; `formats` упорядочены по позиции носителей.
- Обложка выбирается отдельно: предпочитается обложка группы из Cover Art Archive, затем выбранное издание, Official, год, ID; только Front. `cover_release_mbid` может отличаться от `release_mbid`. Не использовать MBID обложки для загрузки треков. `cover_id` — bigint идентификатор изображения; при сериализации JS не терять точность (строка).
- Жанры — только положительные назначения тегов, совпавших с официальным справочником жанров по имени. Это не полный список пользовательских тегов. Сопоставлять с жанрами/тегами Гикотеки через её существующие механизмы.
- Redirects — старый MBID → актуальный MBID. Не путать типы сущностей. Проверять прямое совпадение, затем redirect; при необходимости ограниченно следовать цепочке с защитой от цикла. Сохранять канонический ID при импорте, не создавать дубль после слияния.

## 3. Индексы (уже существуют)

8 PK: artists(id), genres(id), artist_redirects(old_id), release_group_redirects(old_id), release_groups(id), release_group_details(release_group_id), artist_genres(artist_id,genre_id), release_group_genres(release_group_id,genre_id).

17 дополнительных индексов:

| Таблица | Индексы |
|---|---|
| artists | btree lower(name), GIN lower(name) gin_trgm_ops |
| artist_aliases | btree artist_id, btree lower(name), GIN lower(name) gin_trgm_ops |
| artist_relations | btree source_artist_id, btree target_artist_id |
| artist_links | btree artist_id |
| artist_genres | btree genre_id |
| release_groups | btree lower(name), GIN lower(name) gin_trgm_ops |
| release_group_aliases | btree release_group_id, btree lower(name), GIN lower(name) gin_trgm_ops |
| release_group_artists | btree artist_id, btree release_group_id |
| release_group_genres | btree genre_id |

Не создавать индексы заново. `WHERE name = $1` и `WHERE name % $1` не соответствуют индексам по `lower(name)`.

## 4. Маршрутизация

Названия методов условные, адаптировать к интерфейсам репозитория.

| Операция | Источник |
|---|---|
| searchArtists, getArtist, getArtistMembers, getArtistGenres, getArtistLinks | SQL |
| searchAlbums, getAlbum, getArtistAlbums, getAlbumGenres, getAlbumCredits | SQL |
| getAlbumTracks | HTTP release lookup по выбранному release_mbid |
| searchTracks | HTTP recording search, если не найдено в собственном архиве |
| свежие отсутствующие сущности | HTTP fallback опционально, не маскировать ошибки БД как отсутствие данных |
| изображения | CAA/Wikimedia согласно ссылкам, действующий механизм импорта обложек |

## 5. SQL: готовые шаблоны

Все `$1`, `$2` и т.п. — параметры драйвера, не подстановка строк. Использовать `public` явно. Запросы поиска ограничивать по длине ввода, debounce, количеству результатов и времени исполнения. Не запускать нечёткий поиск при пустой строке или 1–2 символах. Начальные параметры: 20 результатов, threshold 0.5, timeout 2–3 с для fuzzy; подобрать на реальном VPS. Не менять глобальные настройки Postgres. Если применяется SET LOCAL, выполнить внутри одной транзакции на одном соединении пула; после timeout откатить транзакцию.

### 5.1 Точный поиск исполнителя с алиасами

```sql
WITH hits AS (
  SELECT id, 2 AS match_kind FROM public.artists
  WHERE lower(name)=lower($1::text)
  UNION ALL
  SELECT artist_id, 1 FROM public.artist_aliases
  WHERE lower(name)=lower($1::text)
), dedup AS (
  SELECT id, max(match_kind) AS match_kind FROM hits GROUP BY id
)
SELECT a.*, d.match_kind
FROM dedup d JOIN public.artists a ON a.id=d.id
ORDER BY d.match_kind DESC, a.album_count DESC NULLS LAST,
         a.link_count DESC NULLS LAST, a.id
LIMIT $2::int;
```

Если точный поиск дал достаточно релевантных вариантов, fuzzy не выполнять. Иначе дополнить результат с дедупликацией MBID. Для альбомов аналогичный запрос: artists→release_groups, artist_aliases→release_group_aliases, artist_id→release_group_id, сортировка по has_official_release, release_count, id. Возвращать artist_credit и disambiguation.

### 5.2 Нечёткий поиск исполнителя с алиасами

```sql
BEGIN READ ONLY;
SET LOCAL statement_timeout = '3s';
SET LOCAL pg_trgm.similarity_threshold = 0.5;
-- следующий SELECT параметризуется приложением
WITH hits AS (
  SELECT id, similarity(lower(name),lower($1::text)) AS score
  FROM public.artists WHERE lower(name) % lower($1::text)
  UNION ALL
  SELECT artist_id, similarity(lower(name),lower($1::text))
  FROM public.artist_aliases WHERE lower(name) % lower($1::text)
), dedup AS (
  SELECT id, max(score) AS score FROM hits GROUP BY id
)
SELECT a.*, d.score FROM dedup d JOIN public.artists a ON a.id=d.id
ORDER BY d.score DESC, a.album_count DESC NULLS LAST,
         a.link_count DESC NULLS LAST, a.id
LIMIT $2::int;
COMMIT;
```

Это стартовый baseline, а не окончательная формула ранжирования: `Pinc Floid` вывел настоящий Pink Floyd лишь шестым при сортировке прежде всего по similarity. Можно тестировать ограниченный бонус полноты/известности или word similarity, не выдавая его за пользовательский рейтинг. Не понижать threshold глобально; fallback 0.3 только при необходимости, с timeout и желательно после уточнения исполнителя. Для русских имён отсутствие алиаса нормально. Не обещать транслитерационный поиск без отдельной реализации.

### 5.3 Нечёткий поиск альбома

```sql
-- в той же схеме транзакции и SET LOCAL, что выше
WITH hits AS (
 SELECT id, similarity(lower(name),lower($1::text)) AS score
 FROM public.release_groups WHERE lower(name) % lower($1::text)
 UNION ALL
 SELECT release_group_id, similarity(lower(name),lower($1::text))
 FROM public.release_group_aliases WHERE lower(name) % lower($1::text)
), dedup AS (
 SELECT id,max(score) AS score FROM hits GROUP BY id
)
SELECT r.*, d.score FROM dedup d JOIN public.release_groups r ON r.id=d.id
ORDER BY d.score DESC, r.has_official_release DESC NULLS LAST,
 r.release_count DESC NULLS LAST, r.id LIMIT $2::int;
```

Если известен MBID исполнителя, предпочтительно сначала отобрать его дискографию по индексу artist_id и искать внутри неё. Не разбирать artist_credit как строку для определения принадлежности.

### 5.4 Карточка и дискография

```sql
SELECT * FROM public.artists WHERE id=$1::uuid;
SELECT new_id FROM public.artist_redirects WHERE old_id=$1::uuid;
SELECT new_id FROM public.release_group_redirects WHERE old_id=$1::uuid;

SELECT r.*, d.release_mbid, d.release_status, d.release_date,
 d.track_count,d.medium_count,d.formats,d.cover_release_mbid,d.cover_id
FROM public.release_groups r
LEFT JOIN public.release_group_details d ON d.release_group_id=r.id
WHERE r.id=$1::uuid;

-- Вся дискография; EXISTS защищает от дубликатов credits.
SELECT r.*, d.release_mbid,d.release_status,d.release_date,
 d.track_count,d.medium_count,d.formats,d.cover_release_mbid,d.cover_id
FROM public.release_groups r
LEFT JOIN public.release_group_details d ON d.release_group_id=r.id
WHERE EXISTS (
 SELECT 1 FROM public.release_group_artists a
 WHERE a.artist_id=$1::uuid AND a.release_group_id=r.id
)
ORDER BY r.first_release_date NULLS LAST,r.id;
```

В архивную дискографию включаются только `r.has_official_release IS TRUE AND r.primary_type IN ('Album','EP','Single') AND cardinality(r.secondary_types)=0`. Фильтрация выполняется до курсора и LIMIT. Любой дополнительный тип исключает релиз, включая сборники, концертные записи, саундтреки и ремиксы. Явный импорт MBID применяет те же ограничения. Для больших дискографий используются ограниченные пачки с детерминированным порядком.

```sql
SELECT a.id,a.name,c.position,c.credited_name,c.join_phrase
FROM public.release_group_artists c JOIN public.artists a ON a.id=c.artist_id
WHERE c.release_group_id=$1::uuid ORDER BY c.position,a.id;

SELECT g.id,g.name FROM public.artist_genres x
JOIN public.genres g ON g.id=x.genre_id WHERE x.artist_id=$1::uuid ORDER BY g.name;
SELECT g.id,g.name FROM public.release_group_genres x
JOIN public.genres g ON g.id=x.genre_id WHERE x.release_group_id=$1::uuid ORDER BY g.name;
SELECT link_type,url FROM public.artist_links WHERE artist_id=$1::uuid ORDER BY link_type,url;
SELECT name,locale,alias_type,is_primary FROM public.artist_aliases WHERE artist_id=$1::uuid;
SELECT name,locale,alias_type,is_primary FROM public.release_group_aliases WHERE release_group_id=$1::uuid;
```

### 5.5 Состав группы и участие исполнителя

```sql
SELECT a.id,a.name,a.artist_type,r.relation_type,r.begin_date,r.end_date,r.ended,r.attributes
FROM public.artist_relations r JOIN public.artists a ON a.id=r.source_artist_id
WHERE r.target_artist_id=$1::uuid AND r.relation_type='member of band'
ORDER BY r.begin_date NULLS LAST,a.name;

-- обратный запрос: группы, в которых состоял исполнитель
SELECT a.id,a.name,r.begin_date,r.end_date,r.ended,r.attributes
FROM public.artist_relations r JOIN public.artists a ON a.id=r.target_artist_id
WHERE r.source_artist_id=$1::uuid AND r.relation_type='member of band'
ORDER BY r.begin_date NULLS LAST,a.name;
```

Направление member of band: участник → группа. Один участник может иметь несколько периодов (Richard Wright). Не схлопывать историю по artist_id. `ended=true` — завершённая связь; false — не отмечена как завершённая (не гарантия актуального состава на сегодня). `attributes` содержат инструменты и другие признаки (`original` и т.д.). Приглашённых музыкантов показывать отдельно: `instrumental supporting musician`, `supporting musician`, `vocal supporting musician`. Другие доступные типы: `is person`, `founder`, `subgroup`, `tribute`, `artist rename`. Не интерпретировать их все как членство; направление остальных брать из семантики типа, а не предполагать одинаковым.

## 6. HTTP API: треклисты, поиск песен

Официальная документация: https://musicbrainz.org/doc/MusicBrainz_API ; поиск: https://musicbrainz.org/doc/MusicBrainz_API/Search ; лимиты: https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting ; CAA: https://musicbrainz.org/doc/Cover_Art_Archive/API .

Base URL `https://musicbrainz.org/ws/2/`. User-Agent с названием, версией и контактом, например `Gikoteka/1.0 (https://gikoteka.top)` (настройка приложения). JSON через `fmt=json`. Глобальный для приложения лимит не более одного запроса в секунду к MusicBrainz, рекомендуемый начальный интервал 1.5–2 с. Все процессы/воркеры используют общий limiter (Redis), включая поиск и повторные попытки; не один limiter на пользователя. Не обходить лимит параллельными запросами. Таймаут, ограниченные ретраи с backoff/jitter, учёт Retry-After при 429/503. 404 — отсутствует или устарел MBID, не бесконечный retry. Соблюдать условия использования API и источников изображений.

### 6.1 Треклист

```http
GET /ws/2/release/{release_mbid}?inc=recordings+artist-credits&fmt=json
```

Один lookup возвращает носители и треки конкретного издания. Использовать `release_group_details.release_mbid`, а не `release_groups.id` и не `cover_release_mbid`. Если выбранное издание отсутствует или без треков, отметить частичный результат; опционально выбрать другое подходящее издание через API (с сохранением фактически использованного MBID). Не смешивать треклисты двух изданий молча.

Из ответа `media[]` → `tracks[]` извлекать:
- `media.position` — номер носителя, `media.format`, опционально title;
- `track.id` — MBID размещения дорожки на конкретном издании;
- `track.position` — порядок на носителе; `track.number` — строка (A1, B2, 01 и т.п.);
- `track.title` (fallback `recording.title`), `track.length` (fallback `recording.length`), длительность в миллисекундах или NULL;
- `track.recording.id` — MBID аудиозаписи, `track.recording.title`;
- `artist-credit` трека, при отсутствии — recording, затем release, с сохранением отдельных artist.id, name и joinphrase.

Сортировать по позиции носителя, позиции трека; не сортировать по текстовому номеру. Не смешивать pregap/data-tracks с обычными музыкальными дорожками, если они присутствуют в ответе. Не удалять отсутствующие позиции без явной политики обновления.

Track, recording и work — разные сущности. Recording может встречаться в нескольких альбомах; work объединяет разные исполнения, но в локальной БД их нет. Не объединять каверы/концертные версии по одному названию. Для идентичности размещения хранить track MBID и release MBID, для идентичности записи — recording MBID. Одна запись может встречаться несколько раз в издании: не делать уникальность треклиста только по recording_id. В Гикотеке каноническая песня выбирается с предпочтением первого подходящего официального обычного альбома перед синглами, сборниками и концертами; это эвристика, не доказательство оригинала. Саундтреки и самостоятельные релизы не исключать безусловно. Если решение неоднозначно, не сливать сущности автоматически.

### 6.2 Поиск песни вне локального архива

```http
GET /ws/2/recording?query={urlencoded_lucene_query}&limit=20&fmt=json
```

Пример Lucene: `recording:"Comfortably Numb" AND artist:"Pink Floyd"`. Экранировать пользовательские значения для Lucene и URL отдельно; не собирать выражения из необработанного ввода. Результат содержит recording MBID, название, credits и доступные сведения о релизах. При необходимости lookup записи с releases и artist-credits или отдельный browse, сопоставление release-group с локальным каталогом. Вложенные связи могут быть неполными; не считать первый релиз оригиналом. Не запускать массовые lookup на каждый результат выдачи. Поиск песни — отдельный метод, не обязательный блокирующий этап импорта альбома.

### 6.3 Обложки

Если `cover_release_mbid` есть, CAA URL: `https://coverartarchive.org/release/{cover_release_mbid}/front-500` (или `front` для оригинального размера); допускаются редиректы и 404. Метаданные `cover_id` не означают, что изображение гарантированно доступно. Для фото исполнителя `artist_links.link_type='image'` может указывать на страницу Wikimedia Commons, а не на файл. Использовать существующую безопасную загрузку/валидацию изображений, не скачивать все изображения справочника. Не смешивать лицензию метаданных и права на обложки.

## 7. Фоновый импорт и целостность

Предложенный контракт задач, не обязательные имена таблиц: `artist-discography:{artistMBID}`, `album-tracks:{releaseGroupMBID}:{releaseMBID}`. Использовать имеющуюся инфраструктуру очередей проекта либо устойчивое состояние задач в основной БД и Redis для блокировок/лимитов. Не полагаться только на память процесса Next.js и не использовать fire-and-forget из request handler. Переиспользовать существующую модерацию и правила публикации.

- После создания/согласования карточки исполнитель доступен сразу; статус наполнения `pending/importing/partial/completed/failed` (адаптировать к текущей модели). Не делать внешний HTTP внутри длинной транзакции основной БД.
- Задача дискографии получает локальные данные, идемпотентно создаёт/обновляет альбомы и связи; затем ставит задачи треклистов выбранных альбомов. Пользователь может открыть уже готовые данные без ожидания остальных.
- Дедупликация задач и тайтлов по типу сущности + каноническому MBID. Общие альбомы нескольких исполнителей не импортировать повторно. Хранить состояние и фактически использованный release MBID; обновление по запросу, не массовая перезагрузка всего каталога.
- При ошибке одной задачи сохранять остальные успешные данные, позволять повтор. Устаревание/недоступность источника не удаляет карточки, оценки, рецензии, желаемое или ручные связи. Обновление справочника отдельно от пользовательского архива.
- Не включать периодическое обновление всего MusicBrainz в эту задачу. Замена справочника в будущем — отдельная операция с проверкой и переключением БД. Не делать дополнительный VPS.

## 8. Проверки и критерии готовности

Фактические тесты локальной v2 (одиночные замеры, не SLA): точный поиск альбома по lower(name) 0.119 мс; fuzzy `Dark Side of the Mon` при 0.3 — 7532 мс, при 0.5 — 345 мс; последний план использовал GIN, 9033 кандидата против 203005 при 0.3, без lossy-блоков. Кеш мог влиять. Поиск исполнителя `Pinc Floid` — 91 мс, нужный результат шестой; другой тест `Pink Floid` ранее давал 82 мс и нужный результат первым. Не утверждать, что ранжирование уже решено. Дискография 165 мс, связи группы 49 мс в предыдущих тестах.

Тестовые ID из фактических данных:
- Pink Floyd artist `83d91898-7763-47d7-b03b-b92132375c47`, album_count=13, link_count=74. Есть одноимённая другая сущность. Проверить отличимость.
- The Dark Side of the Moon: выбранная обложка в логе `956fbc58-362d-43b8-b880-3779e0508559`. Это именно `cover_release_mbid`, НЕ подтверждённый `release_mbid`. Получить оба поля реальным SQL перед тестом API. Ожидаемый track_count выбранного издания по логу — 10.
- Richard Wright: два периода членства; не объединять. Поиск `Пинк Флойд` по точному алиасу не дал результатов в тесте.

Приёмка реализации:
1. SQL-поиск по имени/алиасу, точный и нечёткий, корректная дедупликация и redirects; тесты кириллицы, коротких запросов, пустого результата, таймаута.
2. Альбомы с несколькими исполнителями, одноимённые альбомы, разные primary/secondary types, частичные даты, отсутствующие обложки.
3. Треклист нескольких носителей, порядок, строковые номера, различные track/recording ID, разные release и cover IDs, nullable metadata; один HTTP lookup на выбранное издание в обычном случае.
4. Повторный импорт не создаёт дублей и не меняет оценки; сбой API не блокирует добавление исполнителя; общая очередь соблюдает лимит даже при нескольких воркерах.
5. SQL-адаптер не пишет в справочник; провайдер возвращает единые нормализованные DTO; никаких новых таблиц/индексов в MusicBrainz без отдельного решения.
6. Проверить реальные планы и p95 на VPS до расширения функциональности. При проблемах оптимизировать запросы, а не пересобирать базу по умолчанию.

## 9. Порядок работы для Codex

Сначала прочитать существующий код провайдеров и импорта, части/тайтлы, правила модерации, Redis и конфигурацию. Предложить минимальный diff и переиспользование существующих абстракций. Затем реализовать read-only SQL-адаптер и API-адаптер, маршрутизацию и тесты. Интеграцию фонового импорта и UI выполнять отдельным этапом. Не менять текущую модель проекта без явной необходимости. Не запускать импорт исходных дампов, v3 или глобальное наполнение музыкального архива. Все SQL-примеры этого документа являются шаблонами: проверить их на локальной БД `musicbrainz` в рамках реализации, не тратить время на повторную реконструкцию исходной схемы.
