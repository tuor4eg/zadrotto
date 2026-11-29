"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { ArrowUpRight, BookOpen, Check, Search, Star } from "lucide-react";

import { ArchiveCover, MediaItemTile } from "@/app/media-item-tile";
import { PublicSiteHeader } from "@/components/archive/public-site-header";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { SearchInput } from "@/components/ui/search-input";
import { getMediaCarrierFrame } from "@/lib/media/carrier-frame";
import { formatRatingsCount, formatScore } from "@/lib/ratings/score";
import { AUTHOR_RATING_TONE_CLASS_NAMES, getRatingTone, LIGHT_SURFACE_RATING_TEXT_TONE_CLASS_NAMES, RATING_TEXT_TONE_CLASS_NAMES } from "@/lib/ratings/tone";
import { matchesNormalizedSearch } from "@/lib/search/normalize";

import { entries, events, mediaTypes, review, type LabEntry } from "./sample";
import styles from "./design-lab.module.css";
import { RetroCards, retroEntries } from "./retro-cards";

const directions = [
  { id: "current", label: "A. Current", description: "Текущая шапка, плитки и архивная бумага." },
  { id: "refined", label: "B. Refined", description: "Тёплый архив с ровной сеткой и читаемыми подписями." },
  { id: "editorial", label: "C. Editorial", description: "Журнальный разворот с ведущей рецензией." },
  { id: "modern", label: "D. Modern Archive", description: "Компактный каталог с обложками и панелью фактов." },
  { id: "retro", label: "E. Retro Modern", description: "Фирменная шапка, чистые обложки и бумажное превью." },
  { id: "retro-next", label: "E2. Retro Modern", description: "Фирменная карточка в спокойном окружении. Три исполнения и три контекста." },
] as const;

const components = [
  ["header", "Шапка и поиск"],
  ["catalog", "Сетка записей"],
  ["preview", "Превью и оценка"],
  ["review", "Рецензия"],
  ["feed", "Лента"],
] as const;

type Direction = typeof directions[number]["id"];
type TileLayout = "overlay" | "below";
type Component = typeof components[number][0];
type LabState = {
  query: string;
  setQuery: (value: string) => void;
  filter: string;
  setFilter: (value: string) => void;
  selected: LabEntry;
  select: (entry: LabEntry) => void;
  results: readonly LabEntry[];
};

function mediaLabel(entry: LabEntry) {
  return mediaTypes.find(({ code }) => code === entry.mediaType)?.name;
}

function Score({ score, light = false }: { score: number | null; light?: boolean }) {
  const tones = light ? LIGHT_SURFACE_RATING_TEXT_TONE_CLASS_NAMES : RATING_TEXT_TONE_CLASS_NAMES;
  return <span className={`${styles.score} ${tones[getRatingTone(score)]}`} aria-label={score === null ? "Нет оценки" : undefined}>
    <Star size={14} aria-hidden="true" />{formatScore(score)}
  </span>;
}

function Controls({ state, current }: { state: LabState; current: boolean }) {
  return <div className={styles.controls}>
    <div className={styles.search}>
      <Search size={16} aria-hidden="true" />
      <SearchInput aria-label="Поиск по записям" value={state.query} onChange={event => state.setQuery(event.target.value)} placeholder="Найти запись" />
    </div>
    <Select aria-label="Тип произведения" value={state.filter} onChange={event => state.setFilter(event.target.value)}>
      <option value="">Все типы</option>
      {mediaTypes.map(type => <option key={type.code} value={type.code}>{type.name}</option>)}
    </Select>
    {current
      ? <Button variant="outline" disabled={!state.query && !state.filter} onClick={() => { state.setQuery(""); state.setFilter(""); }}>Сбросить</Button>
      : <button type="button" disabled={!state.query && !state.filter} onClick={() => { state.setQuery(""); state.setFilter(""); }}>Сбросить</button>}
  </div>;
}

function RetroTile({ entry, selected, select, layout }: {
  entry: LabEntry;
  selected: boolean;
  select: () => void;
  layout: TileLayout;
}) {
  return <button type="button" className={styles.retroTile} data-layout={layout} aria-pressed={selected} onClick={select}>
    <ArchiveCover item={entry} carrierFrame={false} className={styles.cover} />
    <span className={styles.retroTileCaption}>
      <strong>{entry.title}</strong>
      <small>{mediaLabel(entry)} · {entry.releaseYear} · {entry.status}</small>
    </span>
    <span className={styles.retroTileScores}>
      <span className={AUTHOR_RATING_TONE_CLASS_NAMES[getRatingTone(entry.averageScore)]}>
        <span className="sr-only">Средняя оценка: </span><Score score={entry.averageScore} />
      </span>
      {entry.personalScore !== null && <span className={`${styles.retroPersonalScore} ${AUTHOR_RATING_TONE_CLASS_NAMES[getRatingTone(entry.personalScore)]}`}>
        Моя <Score score={entry.personalScore} />
      </span>}
    </span>
  </button>;
}

function Specimen({ direction, state, component, tileLayout }: {
  direction: Direction;
  state: LabState;
  component?: Component;
  tileLayout: TileLayout;
}) {
  const id = useId();
  const current = direction === "current";
  const editorial = direction === "editorial";
  const modern = direction === "modern";
  const retroNext = direction === "retro-next";
  const retro = direction === "retro" || retroNext;
  const { selected } = state;
  const header = current || retro ? (
    <PublicSiteHeader author={null} adminNotificationCount={0} currentAdminUser={false}
      controls={<Controls state={state} current={current} />} />
  ) : (
    <header className={styles.masthead}>
      <Link className={styles.wordmark} href="/archive">
        <Image src="/site-logo.png" width={36} height={36} alt="" />
        Гикотека
      </Link>
      <nav aria-label="Навигация Гикотеки">
        <Link href="/archive">Архив</Link>
        <Link href="/feed">Лента</Link>
        <Link href="/collections">Подборки</Link>
        <Link href="/reviews">Рецензии</Link>
      </nav>
    </header>
  );
  const catalog = <section className={styles.catalog} aria-labelledby={`${id}-catalog`}>
    <div className={styles.sectionHeading}>
      <h2 id={`${id}-catalog`}>Архив</h2>
      <span aria-live="polite">Записей: {state.results.length}</span>
    </div>
    {retroNext ? <RetroCards results={state.results} selected={selected} onSelect={state.select} />
      : state.results.length === 0
      ? <p className={styles.empty}>Записи не найдены. Измените запрос или сбросьте фильтр.</p>
      : <div className={styles.covers}>
        {state.results.map(entry => retro
          ? <RetroTile key={entry.id} entry={entry} selected={selected.id === entry.id}
              select={() => state.select(entry)} layout={tileLayout} />
          : current
          ? <div key={entry.id} className={styles.currentTile}>
              <MediaItemTile item={entry} mediaTypes={mediaTypes} showMediaTypeLabel
                subtitle={String(entry.releaseYear)} currentAuthorScore={entry.personalScore}
                selected={selected.id === entry.id} onSelect={() => state.select(entry)} />
              <small className={styles.tileStatus}>{entry.status}</small>
            </div>
          : <div key={entry.id} className={styles.archiveTile}>
              <MediaItemTile item={entry} mediaTypes={mediaTypes} showMediaTypeLabel
                subtitle={`${entry.releaseYear} · ${entry.status}`} currentAuthorScore={entry.personalScore}
                selected={selected.id === entry.id} onSelect={() => state.select(entry)} />
            </div>)}
      </div>}
  </section>;
  const carrier = retro ? getMediaCarrierFrame(selected) : null;
  const introduction = <>
    <p className={styles.meta}>{mediaLabel(selected)} · {selected.releaseYear}</p>
    <h2>{selected.title}</h2>
    {selected.originalTitle !== selected.title && <p className={styles.meta}>{selected.originalTitle}</p>}
  </>;
  const preview = <section className={`${styles.preview} ${current ? "archive-textured-block" : ""}`} aria-label="Превью записи">
    {retro ? <div className={styles.retroPreviewLead}>
      <ArchiveCover item={selected} carrierFrameSize="detail"
        className={`${styles.retroCarrier} ${carrier?.aspectRatioClassName ?? "aspect-[2/3]"}`} mode="contain" />
      <div className={styles.retroPreviewTitle}>{introduction}
        <p className={styles.status}><Check size={14} aria-hidden="true" />{selected.status}</p>
      </div>
    </div> : <ArchiveCover item={selected} carrierFrameSize="compact" className={styles.previewCover} mode="contain" />}
    <div className={styles.identity}>
      {!retro && introduction}
      <p className={styles.summary}>{selected.summary}</p>
      <dl className={styles.ratings}>
        <div><dt>Средняя</dt><dd><Score score={selected.averageScore} light={!modern} /> <small>{formatRatingsCount(selected.ratingsCount)}</small></dd></div>
        <div><dt>Ваша</dt><dd><Score score={selected.personalScore} light={!modern} /></dd></div>
      </dl>
      {!retro && <p className={styles.status}><Check size={14} aria-hidden="true" />{selected.status}</p>}
      <dl className={styles.classification}>
        <div><dt>Жанры</dt><dd>{selected.genres.join(" · ")}</dd></div>
        <div><dt>Теги</dt><dd>{selected.tags.map(tag => <button type="button" key={tag}
            onClick={() => { state.setFilter(""); state.setQuery(tag); }}>{tag}</button>)}</dd></div>
      </dl>
      <a className={styles.source} href={selected.source}>Источник обложки <ArrowUpRight size={14} aria-hidden="true" /></a>
    </div>
  </section>;
  const article = <article className={`${styles.review} ${current ? "archive-review-paper" : ""}`} aria-labelledby={`${id}-review`}>
    {editorial && <ArchiveCover item={entries[0]} carrierFrame={false} className={styles.featureCover} mode="contain" />}
    <div>
      <p className={styles.meta}><BookOpen size={14} aria-hidden="true" /> Рецензия · Half-Life</p>
      <h2 id={`${id}-review`}>{review.title}</h2>
      <p className={styles.byline}>{review.author}</p>
      <p className={styles.excerpt}>{review.excerpt}</p>
    </div>
  </article>;
  const feed = <section className={`${styles.feed} ${current ? "archive-textured-block" : ""}`} aria-labelledby={`${id}-feed`}>
    <h2 id={`${id}-feed`}>Лента</h2>
    <ul>{events.map(event => <li key={event.time}>
      <ArchiveCover item={event.entry} carrierFrame={false} className={styles.thumb} />
      <div><p><strong>{event.author}</strong> {event.action}</p>
      <button type="button" onClick={() => state.select(event.entry)}>{event.entry.title}</button></div>
      {event.score !== undefined && <Score score={event.score} light={!modern} />}
      <time>{event.time}</time>
    </li>)}</ul>
  </section>;

  const specimens: Record<Component, ReactNode> = {
    header: <>{header}{!current && !retro && <Controls state={state} current={false} />}</>,
    catalog: <><Controls state={state} current={current} />{catalog}<p className={styles.meta}>Выбрано: {selected.title}</p></>,
    preview, review: article, feed,
  };

  return <div data-direction={direction} className={`${styles.specimen} ${current ? "archive-page" : ""}`}>
    {component ? specimens[component] : <>
      {header}
      {!current && !retro && <Controls state={state} current={false} />}
      <div className={styles.composition}>
        {editorial && article}
        {catalog}
        {preview}
        {!editorial && article}
        {feed}
      </div>
    </>}
  </div>;
}

export function DesignLab() {
  const [direction, setDirection] = useState<Direction>("current");
  const [other, setOther] = useState<Direction>("refined");
  const [component, setComponent] = useState<Component | "">("");
  const [tileLayout, setTileLayout] = useState<TileLayout>("below");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [selection, setSelection] = useState(entries[0]);
  const [retroSelection, setRetroSelection] = useState(retroEntries[0]);

  function matches(entry: LabEntry) {
    return (!filter || entry.mediaType === filter)
      && matchesNormalizedSearch([entry.title, entry.originalTitle, ...entry.genres, ...entry.tags], query);
  }
  function stateFor(option: Direction): LabState {
    const retroNext = option === "retro-next";
    return {
      query, setQuery, filter, setFilter,
      selected: retroNext ? retroSelection : selection,
      select: retroNext ? setRetroSelection : setSelection,
      results: (retroNext ? retroEntries : entries).filter(matches),
    };
  }
  const showTileLayout = (!component || component === "catalog")
    && (direction === "retro" || (component && other === "retro"));
  const active = directions.find(option => option.id === direction)!;
  const comparison = directions.find(option => option.id === other)!;

  return <main className={styles.lab}>
    <div className={styles.toolbar}>
      <div>
        <h1>Лаборатория дизайна</h1>
        <p>Черновые направления на одних и тех же записях. Оценки, статусы, рецензия и лента демонстрационные.</p>
      </div>
      <div className={styles.switches}>
        <div className={styles.directions} role="group" aria-label="Визуальное направление">
          {directions.map(option => <button key={option.id} type="button" aria-pressed={direction === option.id}
            onClick={() => {
              if (option.id === other) setOther(direction);
              setDirection(option.id);
            }}>{option.label}</button>)}
        </div>
        <label>Сравнение
          <Select value={component} onChange={event => setComponent(event.target.value as Component | "")}>
            <option value="">Вся страница</option>
            {components.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
        </label>
        {showTileLayout && <label>Плитки Retro Modern
          <Select value={tileLayout} onChange={event => setTileLayout(event.target.value === "overlay" ? "overlay" : "below")}>
            <option value="below">Под обложкой</option>
            <option value="overlay">Поверх обложки</option>
          </Select>
        </label>}
        {component === "preview" && <label>Запись
          <Select value={selection.code} onChange={event => {
            const entry = entries.find(item => item.code === event.target.value);
            const retroEntry = retroEntries.find(item => item.code === event.target.value);
            if (entry) setSelection(entry);
            if (retroEntry) setRetroSelection(retroEntry);
          }}>
            {entries.map(entry => <option key={entry.id} value={entry.code}>{entry.title}</option>)}
          </Select>
        </label>}
        {component && <label>С чем сравнить
          <Select value={other} onChange={event => setOther(event.target.value as Direction)}>
            {directions.filter(option => option.id !== direction).map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </Select>
        </label>}
      </div>
    </div>
    <div className={component ? styles.comparison : styles.single}>
      <section className={styles.column} aria-label={active.label}>
        <div className={styles.caption}><strong>{active.label}</strong> <span>{active.description}</span></div>
        <Specimen direction={direction} state={stateFor(direction)} component={component || undefined} tileLayout={tileLayout} />
      </section>
      {component && <section className={styles.column} aria-label={comparison.label}>
        <div className={styles.caption}><strong>{comparison.label}</strong> <span>{comparison.description}</span></div>
        <Specimen direction={other} state={stateFor(other)} component={component} tileLayout={tileLayout} />
      </section>}
    </div>
  </main>;
}
