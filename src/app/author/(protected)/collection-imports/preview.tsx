"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import type { getCollectionImport, getCollectionImportResults } from "@/db/queries/collection-imports";
import { RESULT_CATEGORIES, type ResultCategory } from "@/lib/collection-import/background-model";
import { formatScore } from "@/lib/ratings/score";
import { importRequest } from "./api-client";
import { confirmationChoices, formatEntryCount, parseChoices, selectedCount, type Choice } from "./selection";

export type ImportDetail = NonNullable<Awaited<ReturnType<typeof getCollectionImport>>>;
type ResultPage = Extract<Awaited<ReturnType<typeof getCollectionImportResults>>, { kind: "ok" }>;
type Row = ResultPage["results"][number];
type Candidate = Row["candidates"][number];

const LABELS: Record<ResultCategory, string> = {
  existing_by_id: "Уже есть в архиве",
  new_by_id: "Будут добавлены",
  title_year_review: "Требуют проверки",
  ambiguous: "Неоднозначные",
  missing: "Не найдены",
  technical_error: "Технические ошибки",
};

const SELECTION_EVENT = "gikoteka:collection-preview";
const localFallback = new Map<string, string>();
function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(SELECTION_EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(SELECTION_EVENT, notify);
  };
}

function readChoices(key: string) {
  try { return localFallback.get(key) ?? localStorage.getItem(key) ?? ""; }
  catch { return localFallback.get(key) ?? ""; }
}

const candidateKey = (candidate: Candidate) => `${candidate.mediaType}:${candidate.externalId}:${candidate.mediaItemId ?? ""}`;
const formatCount = new Intl.NumberFormat("ru-RU");

export function ImportPreview({ task, authorId, enabled, onConfirmed }: {
  task: ImportDetail; authorId: number; enabled: boolean; onConfirmed: () => Promise<void>;
}) {
  const [transferRatings, setTransferRatings] = useState(true);
  const [overwriteRatings, setOverwriteRatings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [category, setCategory] = useState<ResultCategory>();
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; data?: ResultPage; error?: string }>();
  const requestKey = `${category}:${page}:${refresh}`;
  const visible = loaded?.key === requestKey ? loaded : undefined;
  const selectionKey = `gikoteka:collection-preview:v1:${authorId}:${task.id}`;
  const stored = useSyncExternalStore(subscribe, () => readChoices(selectionKey), () => "");
  const choices = stored ? parseChoices(stored) : {};

  function updateChoice(position: number, patch: Choice) {
    const expiresAt = new Date(task.expiresAt ?? 0).getTime();
    const next = parseChoices(readChoices(selectionKey));
    next[position] = { ...next[position], ...patch };
    const value = JSON.stringify({ expiresAt, choices: next });
    try { localStorage.setItem(selectionKey, value); }
    catch { localFallback.set(selectionKey, value); }
    window.dispatchEvent(new Event(SELECTION_EVENT));
  }

  useEffect(() => {
    if (!expanded || !category) return;
    const controller = new AbortController();
    importRequest<ResultPage>(`/${task.id}/results?category=${category}&page=${page}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setLoaded({ key: requestKey, data }); })
      .catch((error: Error) => { if (!controller.signal.aborted) setLoaded({ key: requestKey, error: error.message }); });
    return () => controller.abort();
  }, [expanded, category, page, requestKey, task.id]);

  const groups = [
    { label: "Уже есть в архиве", count: task.counts.existing_by_id, color: "bg-emerald-600" },
    { label: "Будут добавлены в архив", count: task.counts.new_by_id, color: "bg-blue-500" },
    { label: "Требуют уточнения", count: task.counts.title_year_review + task.counts.ambiguous, color: "bg-amber-500" },
    { label: "Не найдены", count: task.counts.missing, color: "bg-stone-400" },
    { label: "Технические ошибки", count: task.counts.technical_error, color: "bg-red-500" },
  ];
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  const selected = selectedCount(task.counts.existing_by_id + task.counts.new_by_id, choices, total);
  const locked = task.stage !== "ready" || submitting;

  async function confirm() {
    if (locked || !enabled) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      await importRequest(`/${task.id}/confirm`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choices: confirmationChoices(choices), transferRatings, overwriteRatings: transferRatings && overwriteRatings }),
      });
      await onConfirmed();
    } catch (error) {
      setSubmitError((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return <section className="grid gap-5 rounded-xl border border-stone-200 bg-white p-4 sm:p-6" aria-label="Предпросмотр импорта">
    <header className="grid gap-2">
      <h2 className="text-lg font-semibold">Коллекция Кинопоиска</h2>
      <p className="text-sm text-stone-600">{task.stage === "ready" ? "Сопоставление завершено" : task.stage === "applied" ? "Импорт завершён" : "Импорт выполняется"}</p>
      <p className="text-2xl font-semibold tabular-nums">{formatEntryCount(total)}</p>
    </header>
    {total > 0 ? <div className="flex h-1 overflow-hidden rounded-full" aria-hidden="true">
      {groups.filter((group) => group.count > 0).map((group) =>
        <span key={group.label} className={group.color} style={{ width: `${group.count / total * 100}%` }} />)}
    </div> : null}
    <ul className="grid gap-3">
      {groups.filter((group) => group.count > 0 || group.label !== "Технические ошибки").map((group) =>
        <li key={group.label} className="flex items-center justify-between gap-4 text-sm sm:text-base">
          <span className="flex min-w-0 items-center gap-2"><span aria-hidden className={`size-2.5 shrink-0 rounded-full ${group.color}`} />{group.label}</span>
          <span className="font-semibold tabular-nums">{formatCount.format(group.count)}</span>
        </li>)}
    </ul>
    {task.stage === "ready" ? <div className="grid gap-3 border-t border-stone-200 pt-4">
      <label className="flex min-h-9 items-center gap-3 text-sm sm:text-base">
        <input type="checkbox" className="size-5 accent-stone-900" checked={transferRatings} disabled={locked}
          onChange={(event) => setTransferRatings(event.target.checked)} />
        Перенести мои оценки
      </label>
      <label className="flex min-h-9 items-center gap-3 text-sm sm:text-base">
        <input type="checkbox" className="size-5 accent-stone-900" checked={overwriteRatings} disabled={locked || !transferRatings}
          onChange={(event) => setOverwriteRatings(event.target.checked)} />
        Перезаписать существующие оценки
      </label>
      <p className="text-sm text-stone-600">Новые записи публикуются по правилам вашего профиля и автоматической проверки.</p>
      {submitError ? <p role="alert" className="text-sm text-red-700">{submitError}</p> : null}
      <Button className="h-auto min-h-11 w-full whitespace-normal py-3" disabled={locked || !enabled || selected === 0}
        onClick={() => void confirm()}>
        {submitting ? "Запускаем импорт…" : `Импортировать ${formatEntryCount(selected)}`}
      </Button>
    </div> : null}
    <div className="border-t border-stone-200 pt-4">
      <Button variant="ghost" className="w-full justify-between px-0" aria-expanded={expanded} aria-controls="collection-import-details"
        onClick={() => setExpanded((value) => !value)}>
        Подробный разбор
        <ChevronDown aria-hidden className={expanded ? "rotate-180" : ""} />
      </Button>
    </div>
    {expanded ? <div id="collection-import-details" className="grid gap-3">
    <p className="text-sm text-stone-600">Совпадения по ID уже выбраны. Изменения выбора сохраняются в этом браузере.</p>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {RESULT_CATEGORIES.map((item) => <Button key={item} variant={category === item ? "secondary" : "outline"}
        aria-expanded={category === item} aria-controls={category === item ? "collection-results" : undefined}
        disabled={task.counts[item] === 0} className="h-auto min-h-11 justify-between text-left"
        onClick={() => { setCategory(category === item ? undefined : item); setPage(1); }}>
        <span>{LABELS[item]}</span><span className="flex items-center gap-2 tabular-nums">{formatCount.format(task.counts[item])}<ChevronDown aria-hidden /></span>
      </Button>)}
    </div>

    {category ? <div id="collection-results" className="grid min-w-0 gap-3 rounded-lg border border-stone-200 bg-white p-3 sm:p-5">
      <h3 className="text-base font-semibold">{LABELS[category]}</h3>
      {!visible ? <p role="status" className="text-sm text-stone-600">Загружаем записи…</p> : null}
      {visible?.error ? <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-red-700">{visible.error}</p>
        <Button size="sm" variant="outline" onClick={() => setRefresh((value) => value + 1)}>Повторить загрузку</Button>
      </div> : null}
      {visible?.data ? <>
        {visible.data.results.length === 0 ? <p className="text-sm text-stone-600">Здесь пока нет записей.</p> : <ul className="divide-y divide-stone-200">
          {visible.data.results.map((row) => <li key={row.position} className="py-3 first:pt-0 last:pb-0">
            <PreviewRow row={row} disabled={locked} choice={choices[row.position]} update={(patch) => updateChoice(row.position, { ...patch, defaultSelected: row.preselected })} />
          </li>)}
        </ul>}
        {page > 1 || visible.data.hasMore ? <nav className="flex flex-wrap items-center gap-2" aria-label="Страницы результатов">
          <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Назад</Button>
          <span className="px-1 text-sm text-stone-600">Страница {page}</span>
          <Button size="sm" variant="outline" disabled={!visible.data.hasMore} onClick={() => setPage(page + 1)}>Дальше</Button>
        </nav> : null}
      </> : null}
    </div> : null}
    </div> : null}
  </section>;
}

function PreviewRow({ row, choice, update, disabled }: { row: Row; choice?: Choice; disabled: boolean; update: (patch: Choice) => void }) {
  const needsCandidate = row.category === "ambiguous" || row.archiveDuplicate === true;
  const candidate = row.confirmed
    ? row.candidates.find((item) => candidateKey(item) === row.selectedCandidateKey)
    : needsCandidate
    ? row.candidates.find((item) => candidateKey(item) === choice?.candidate)
    : row.candidates[0];
  const selectable = Boolean(candidate);
  const included = selectable && (row.confirmed ? Boolean(row.selectedCandidateKey) : (choice?.included ?? row.preselected));
  return <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] sm:items-start sm:gap-4">
    <div className="min-w-0 break-words">
      <p className="font-medium">{row.entry.title}{row.entry.releaseYear ? ` (${row.entry.releaseYear})` : ""}</p>
      {row.entry.originalTitle ? <p className="text-sm text-stone-600">{row.entry.originalTitle}</p> : null}
      <p className="text-sm text-stone-600">Кинопоиск · {row.entry.rating?.value ?? "—"}</p>
    </div>
    <div className="min-w-0 break-words text-sm text-stone-700">
      {needsCandidate && row.candidates.length > 0 ? (
        <label className="grid gap-1">
          {row.archiveDuplicate ? "Подтвердите запись из архива" : "Кандидат"}
          <Select disabled={disabled} aria-label={`Кандидат для «${row.entry.title}»`} value={candidate ? candidateKey(candidate) : ""} onChange={(event) =>
            update({ candidate: event.target.value, included: Boolean(event.target.value) })}>
            <option value="">Не выбран</option>
            {row.candidates.map((item) => <option value={candidateKey(item)} key={candidateKey(item)}>{item.title}{item.releaseYear ? ` (${item.releaseYear})` : ""} · {item.mediaType === "series" ? "сериал" : item.mediaType === "anime" ? "аниме" : item.mediaType === "film" ? "фильм" : item.mediaType}{item.externalId ? ` · TMDB ${item.externalId}` : ""}{item.mediaItemId ? ` · архив №${item.mediaItemId}` : ""}</option>)}
          </Select>
        </label>
      ) : candidate ? <p>{candidate.title}{candidate.releaseYear ? ` (${candidate.releaseYear})` : ""} · {candidate.mediaType === "series" ? "сериал" : "фильм"}</p>
        : row.category === "ambiguous" ? <p>Кандидаты недоступны для выбора.</p>
          : row.category === "technical_error" ? <p>Не удалось получить данные для сопоставления.</p> : null}
      {row.applyStatus === "applied" ? <p className="text-emerald-700">Импортировано</p> : null}
      {row.applyStatus === "skipped" ? <p className="text-stone-600">Данные уже сохранены</p> : null}
      {row.applyStatus === "error" ? <p className="text-red-700">{row.applyError === "archive-changed" ? "Архив изменился. Запустите новое сопоставление." : "Не удалось импортировать запись."}</p> : null}
      {candidate?.mediaItemId ? <p className="text-stone-600">Моя оценка в Гикотеке · {formatScore(candidate.personalScore)}</p> : null}
    </div>
    {selectable ? <label className="flex min-h-8 items-center gap-2 text-sm sm:justify-end">
      <input type="checkbox" className="size-4 accent-stone-900" checked={included} disabled={disabled} onChange={(event) => update({ included: event.target.checked })} />
      Включить<span className="sr-only"> «{row.entry.title}»</span>
    </label> : null}
  </div>;
}
