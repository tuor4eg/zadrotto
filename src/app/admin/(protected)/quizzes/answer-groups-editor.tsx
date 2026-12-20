"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { QuizAnswerPicker } from "@/components/quizzes/quiz-answer-picker";
import { Select } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { SearchableFranchiseSelect, type SearchableFranchiseOption } from "@/components/ui/searchable-franchise-select";
import type { AdminAnswerGroup, QuizAnswerGroupInput } from "@/db/queries/quiz-answer-groups";
import type { MediaTypeOption } from "@/lib/media/types";
import { previewQuizSeries } from "./actions";

type Row = AdminAnswerGroup & { key: number };
const empty = (key: number): Row => ({ key, items: [], seriesId: null, seriesTitle: null, includeDescendants: true });

function OrderButtons<T>({ rows, index, change, label }: {
  rows: T[]; index: number; change: (rows: T[]) => void; label: string;
}) {
  function move(to: number) {
    const next = [...rows];
    next.splice(to, 0, ...next.splice(index, 1));
    change(next);
  }
  return <div className="flex">
    <Button size="icon" variant="ghost" aria-label={`Выше — ${label}`} disabled={!index} onClick={() => move(index - 1)}><ArrowUp /></Button>
    <Button size="icon" variant="ghost" aria-label={`Ниже — ${label}`} disabled={index === rows.length - 1} onClick={() => move(index + 1)}><ArrowDown /></Button>
    <Button size="icon" variant="ghost" aria-label={`Удалить — ${label}`} onClick={() => change(rows.filter((_, i) => i !== index))}><Trash2 /></Button>
  </div>;
}

export function AnswerGroupsEditor({ initial, series, locked, mediaTypes, allowed, typesChanged, initialShowTotal }: {
  initial: AdminAnswerGroup[]; series: SearchableFranchiseOption[]; locked: boolean;
  mediaTypes: MediaTypeOption[]; allowed: string[]; typesChanged: boolean; initialShowTotal: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(() => initial.length
    ? initial.map((group, key) => ({ ...group, key })) : [empty(0), empty(1)]);
  const nextId = useRef(rows.length);
  const [edited, setEdited] = useState(false);
  const [refresh, setRefresh] = useState(false);
  const [showTotal, setShowTotal] = useState(initialShowTotal);
  const rebuild = !locked && (!initial.length || edited || typesChanged || refresh);
  function change(next: Row[]) {
    setRows(next);
    setEdited(true);
  }

  const groups: QuizAnswerGroupInput[] = rows.map(row => row.seriesId === null
    ? { mediaItemIds: row.items.map(item => item.id) }
    : { seriesId: row.seriesId, includeDescendants: row.includeDescendants });
  const selectedSeries = groups.filter(group => "seriesId" in group && group.seriesId > 0);
  const request = rebuild && selectedSeries.length ? JSON.stringify(selectedSeries) : "";
  const [preview, setPreview] = useState<{ request: string; allowed: string[]; counts: number[] }>();
  useEffect(() => {
    if (!request) return;
    let active = true;
    const timer = setTimeout(async () => {
      const counts = await previewQuizSeries(JSON.parse(request), allowed).catch(() => []);
      if (active) setPreview({ request, allowed, counts });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [request, allowed]);
  const counts = preview?.request === request && preview.allowed === allowed ? preview.counts : null;
  const bySeries = new Map(selectedSeries.map((group, i) => [group, counts ? counts[i] ?? "нет данных" : "…"]));

  return <section className="grid gap-3 text-sm">
    <h3 className="font-medium">Правильные ответы · максимум очков — {rows.length}</h3>
    <p className="text-xs text-stone-500">Добавьте минимум два ответа. Любая запись внутри одного ответа приносит одно очко только один раз. После трёх ошибок подряд проверка догадок приостанавливается на 30 секунд.</p>
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={showTotal} disabled={locked} onChange={event => setShowTotal(event.target.checked)} />
      Показывать число правильных ответов
    </label>
    <input type="hidden" name="showTotal" value={showTotal ? "1" : "0"} />
    <input type="hidden" name="attemptLimit" value={rows.length} />
    {rebuild && <input type="hidden" name="answerGroups" value={JSON.stringify(groups)} />}
    {!locked && initial.some(group => group.seriesId !== null) && <label className="flex items-center gap-2">
      <input type="checkbox" checked={rebuild} disabled={edited || typesChanged} onChange={event => setRefresh(event.target.checked)} />
      Обновить состав серий при сохранении
    </label>}
    {rows.map((row, i) => {
      const update = (patch: Partial<Row>) => change(rows.map(r => r === row ? { ...r, ...patch } : r));
      const isSeries = row.seriesId !== null;
      const count = isSeries && rebuild ? bySeries.get(groups[i]) ?? 0 : row.items.length;
      return <div key={row.key} className="grid min-w-0 gap-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <strong>Ответ №{i + 1} · вариантов — {count}</strong>
          {!locked && <OrderButtons rows={rows} index={i} change={change} label={`ответ №${i + 1}`} />}
        </div>
        {!locked && <Select aria-label={`Источник ответа №${i + 1}`}
          value={isSeries ? "series" : "items"} onChange={event => update({ ...empty(row.key), seriesId: event.target.value === "series" ? 0 : null })}>
          <option value="items">Запись или несколько вариантов</option>
          <option value="series">Серия</option>
        </Select>}
        {isSeries && <>
          {locked ? <p>{row.seriesTitle}</p> : <SearchableFranchiseSelect id={`series-${row.key}`} name={`series-${row.key}`} options={series}
            value={String(row.seriesId || "")} emptyLabel="Выберите серию" onChange={value => update({ seriesId: Number(value) })} />}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={row.includeDescendants} disabled={locked} onChange={event => update({ includeDescendants: event.target.checked })} />
            Включать дочерние серии
          </label>
        </>}
        {(!isSeries || !rebuild) && row.items.map((item, index) => <div key={item.id} className="flex items-center justify-between gap-2">
          <span>{item.title} · {mediaTypes.find(t => t.code === item.mediaType)?.name ?? item.mediaType} #{item.id}</span>
          {!locked && !isSeries && <OrderButtons rows={row.items} index={index} change={items => update({ items })} label={item.title} />}
        </div>)}
        {!locked && !isSeries && <QuizAnswerPicker key={row.items.length} inputName={`variant-${row.key}`} mediaTypes={mediaTypes}
          allowedMediaTypes={allowed} disabled={!allowed.length} onSelect={item => {
            if (item && !row.items.some(existing => existing.id === item.id)) update({ items: [...row.items, item] });
          }} />}
      </div>;
    })}
    {!locked && <Button variant="outline" onClick={() => change([...rows, empty(nextId.current++)])}><Plus />Добавить ответ</Button>}
  </section>;
}
