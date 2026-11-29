"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Ellipsis } from "lucide-react";

import { MediaItemTile } from "@/app/media-item-tile";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { RatingScoreButtons } from "@/components/ui/rating-score-buttons";

import { entries, mediaTypes, type LabEntry } from "./sample";
import styles from "./retro-cards.module.css";

export const retroEntries: readonly LabEntry[] = [
  entries[0],
  { ...entries[1], averageScore: 56, personalScore: 40 },
  { ...entries[2], averageScore: 36 },
  { ...entries[3], title: "Унесённые призраками — Sen to Chihiro no Kamikakushi" },
  entries[4],
  {
    id: 6, code: "myst", title: "Myst", originalTitle: "Myst",
    mediaType: "game", mediaCarrierCode: "pc/win9x", releaseYear: 1993,
    coverUrl: null, source: "https://cyan.com/games/myst/",
    genres: ["Головоломка", "Приключения"], tags: ["ПК"],
    averageScore: null, ratingsCount: 0, personalScore: null, status: "Хочу пройти",
    summary: "Книга переносит игрока на остров с загадочными механизмами и следами его обитателей.",
  },
];

const variants = [
  ["original", "Original"],
  ["refined", "Refined"],
  ["collector", "Collector"],
] as const;

type Tier = "S" | "A";

export function RetroCards({ results, selected, onSelect }: {
  results: readonly LabEntry[];
  selected: LabEntry;
  onSelect: (entry: LabEntry) => void;
}) {
  const [variant, setVariant] = useState("all");
  const [context, setContext] = useState("archive");
  const [size, setSize] = useState("regular");
  const [entriesById, setEntriesById] = useState<Record<number, LabEntry>>({});
  const [tiersById, setTiersById] = useState<Record<number, Tier>>({});
  const [actionEntryId, setActionEntryId] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitleId = useId();
  const actionEntry = retroEntries.find(entry => entry.id === actionEntryId);
  const entryForAction = actionEntry ? entriesById[actionEntry.id] ?? actionEntry : null;
  const visibleVariants = variants.filter(([key]) => variant === "all" || key === variant);

  useEffect(() => {
    const panel = dialog.current;
    if (actionEntryId !== null && panel && !panel.open) panel.showModal();
  }, [actionEntryId]);

  function openActions(entry: LabEntry) {
    setActionEntryId(entry.id);
  }

  function updateEntry(entry: LabEntry, change: Partial<Pick<LabEntry, "personalScore" | "status">>) {
    const updated = { ...entry, ...change };
    setEntriesById(previous => ({ ...previous, [entry.id]: updated }));
    if (selected.id === entry.id) onSelect(updated);
  }

  function renderCards(items: readonly LabEntry[]) {
    return <div className={styles.grid}>
      {items.map(item => {
        const entry = entriesById[item.id] ?? item;
        return <div key={entry.id} className={styles.card}>
          <MediaItemTile item={entry} mediaTypes={mediaTypes} showMediaTypeLabel
            subtitle={`${entry.releaseYear}${entry.status ? ` · ${entry.status}` : ""}`}
            currentAuthorScore={entry.personalScore} selected={selected.id === entry.id}
            onSelect={() => onSelect(entry)} onRatingClick={() => openActions(entry)} />
          <button type="button" className={styles.actions}
            aria-label={`Действия с записью «${entry.title}»`} aria-haspopup="dialog"
            onClick={() => openActions(entry)}>
            <Ellipsis size={16} aria-hidden="true" />
          </button>
        </div>;
      })}
    </div>;
  }

  return <div className={styles.lab} data-size={size}>
    <div className={styles.controls}>
      <label>Карточки
        <Select value={variant} onChange={event => setVariant(event.target.value)}>
          <option value="all">Сравнить все</option>
          {variants.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
      </label>
      <label>Контекст
        <Select value={context} onChange={event => setContext(event.target.value)}>
          <option value="archive">Архив</option>
          <option value="collection">Подборка</option>
          <option value="tier">Тир-лист</option>
        </Select>
      </label>
      <label>Размер
        <Select value={size} onChange={event => setSize(event.target.value)}>
          <option value="regular">Обычный</option>
          <option value="compact">Компактный</option>
        </Select>
      </label>
    </div>
    {results.length === 0 && <p>Записи не найдены. Измените запрос или сбросьте фильтр.</p>}
    {results.length > 0 && visibleVariants.map(([key, label]) => <section key={key} className={styles.variant} data-card-variant={key} aria-label={label}>
      <h3>{label}</h3>
      {context === "archive" && renderCards(results)}
      {context === "collection" && <div className={styles.collection}>
        <h4>Миры, в которые хочется вернуться</h4>
        {renderCards(results)}
      </div>}
      {context === "tier" && <div className={styles.tierBoard}>
        {(["S", "A"] as const).map(tier => <section key={tier} className={styles.tier} aria-label={`Уровень ${tier}`}>
          <h4>{tier}</h4>
          {renderCards(results.filter((entry, index) => (tiersById[entry.id] ?? (index < 3 ? "S" : "A")) === tier))}
        </section>)}
      </div>}
    </section>)}
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={dialogTitleId} onClose={() => setActionEntryId(null)}>
      {entryForAction && <>
        <h3 id={dialogTitleId}>{entryForAction.title}</h3>
        <RatingScoreButtons selectedScore={entryForAction.personalScore} variant="archive"
          getButtonProps={(_, { isSelected }) => ({ type: "button", "aria-pressed": isSelected })}
          onScoreClick={(score, { isSelected }) => updateEntry(entryForAction, { personalScore: isSelected ? null : score })} />
        <div className={styles.dialogActions}>
          <Button variant="outline" aria-pressed={entryForAction.status === "В желаемом" || entryForAction.status.startsWith("Хочу ")}
            onClick={() => updateEntry(entryForAction, { status: entryForAction.status === "В желаемом" || entryForAction.status.startsWith("Хочу ") ? "" : "В желаемом" })}>
            Желаемое
          </Button>
          {context === "tier" && <Select aria-label="Переместить на уровень"
            value={tiersById[entryForAction.id] ?? (results.findIndex(entry => entry.id === entryForAction.id) < 3 ? "S" : "A")}
            onChange={event => {
              const tier = event.target.value === "S" ? "S" : "A";
              setTiersById(previous => ({ ...previous, [entryForAction.id]: tier }));
            }}>
            <option value="S">Уровень S</option>
            <option value="A">Уровень A</option>
          </Select>}
          <Button onClick={() => dialog.current?.close()}>Готово</Button>
        </div>
      </>}
    </dialog>
  </div>;
}
