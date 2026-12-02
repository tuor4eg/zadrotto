"use client";

import { Search, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { ToggleSwitch } from "@/components/ui/route-switch";
import { SearchInput } from "@/components/ui/search-input";
import type { NewEntryRelationship } from "@/lib/media/entry-sources";
import { normalizeSearchText } from "@/lib/search/normalize";

type RelationshipOption = {
  id: number;
  title: string;
  originalTitle: string | null;
  mediaTypeName: string;
  releaseYear: number | null;
};

export function NewEntryRelationshipFields() {
  const [enabled, setEnabled] = useState(false);
  const [direction, setDirection] = useState<NewEntryRelationship["direction"]>("source");
  const [text, setText] = useState("");
  const [selected, setSelected] = useState<(RelationshipOption & Pick<NewEntryRelationship, "direction">)[]>([]);
  const [result, setResult] = useState<{ query: string; items: RelationshipOption[]; failed?: boolean }>();
  const query = normalizeSearchText(text);
  const searching = enabled && query.length >= 2;
  const current = searching && result?.query === query ? result : undefined;
  const availableItems = current?.items.filter(item =>
    !selected.some(relationship => relationship.direction === direction && relationship.id === item.id),
  ) ?? [];

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query });
        const response = await fetch(`/api/media/relationship-search?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Search failed");
        const { items } = await response.json() as { items: RelationshipOption[] };
        if (!controller.signal.aborted) setResult({ query, items });
      } catch {
        if (!controller.signal.aborted) setResult({ query, items: [], failed: true });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searching]);

  return (
    <div className="grid gap-4 sm:col-span-2 lg:col-span-3">
      <div><ToggleSwitch checked={enabled} label="Добавить связи" onCheckedChange={setEnabled} /></div>
      {enabled && (
        <>
          <fieldset>
            <legend className="text-sm font-medium text-stone-700">Это произведение:</legend>
            <div className="mt-2 grid gap-2">
              {([
                ["source", "основано на другом произведении"],
                ["adaptation", "является первоисточником для другого произведения"],
              ] as const).map(([value, label]) => (
                <label key={value} className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    className="mt-0.5 size-4 accent-stone-900"
                    name="entryRelationshipDirection"
                    value={value}
                    checked={direction === value}
                    onChange={() => setDirection(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-stone-400" />
            <SearchInput
              aria-label={direction === "source" ? "Найти первоисточник" : "Найти адаптацию"}
              placeholder={direction === "source" ? "найти первоисточник" : "найти адаптацию"}
              className="pl-9"
              maxLength={200}
              value={text}
              onChange={event => setText(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
            />
          </div>
          {selected.length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label="Выбранные связи">
              {selected.map(item => {
                const key = `${item.direction}:${item.id}`;
                const label = item.direction === "source" ? "Первоисточник" : "Адаптация";
                return (
                  <li key={key} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-stone-200/80 py-0.5 pl-2.5 pr-1 text-xs text-stone-800">
                    <input type="hidden" name="entryRelationships" value={key} />
                    <span className="min-w-0 break-words"><span className="text-stone-600">{label} · </span>{item.title}</span>
                    <Button type="button" size="icon" variant="ghost" className="size-6 shrink-0 rounded-full"
                      aria-label={`Удалить связь «${item.title}» (${label.toLowerCase()})`}
                      onClick={() => setSelected(items => items.filter(relationship =>
                        relationship.id !== item.id || relationship.direction !== item.direction,
                      ))}>
                      <X aria-hidden className="size-3.5" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {searching && (
            availableItems.length ? (
              <ul className="max-h-56 overflow-y-auto rounded-md border border-stone-200 bg-white p-1">
                {availableItems.map((item) => (
                  <li key={item.id}>
                    <button type="button" className="block w-full rounded-sm px-2.5 py-2 text-left text-sm text-stone-700 hover:bg-stone-100 focus-visible:bg-stone-100" onClick={() => {
                      setSelected(items => [...items, { ...item, direction }]);
                      setText("");
                    }}>
                      <span className="block font-medium">{item.title}</span>
                      <span className="block text-xs text-stone-500">
                        {[item.originalTitle !== item.title ? item.originalTitle : null, item.mediaTypeName, item.releaseYear].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-stone-500" role={current?.failed ? "alert" : "status"}>
                {!current ? "Поиск…" : current.failed ? "Не удалось найти записи." : current.items.length ? "Все найденные записи уже выбраны." : "Ничего не найдено."}
              </p>
            )
          )}
        </>
      )}
    </div>
  );
}
