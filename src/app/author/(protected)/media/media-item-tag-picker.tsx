"use client";

import { useId, useState } from "react";
import { Search, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/form";
import { SearchInput } from "@/components/ui/search-input";
import { normalizeSearchText } from "@/lib/search/normalize";
import { parseTagTitle } from "@/lib/tags/model";
import { useTagSearch, type TagSearchOption } from "@/lib/tags/use-tag-search";

export function MediaItemTagPicker({ disabled }: { disabled: boolean }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<TagSearchOption[]>([]);
  const [newTitles, setNewTitles] = useState<string[]>([]);
  const result = useTagSearch(query);
  let newTitle = "";
  try { newTitle = parseTagTitle(query); } catch { /* No valid title to create. */ }
  const normalizedTitle = normalizeSearchText(newTitle);
  const canCreate = Boolean(result && !result.error && newTitle && newTitles.length < 50
    && ![...result.items, ...selected].some(tag => normalizeSearchText(tag.title) === normalizedTitle)
    && !newTitles.some(title => normalizeSearchText(title) === normalizedTitle));
  const options = result?.items.filter((option) => !selected.some((tag) => tag.id === option.id)) ?? [];

  return (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor={id}>Теги</Label>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-stone-400" />
        <SearchInput id={id} className="pl-9" placeholder="Найти или создать тег"
          value={query} maxLength={80} disabled={disabled}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      </div>
      {options.length ? (
        <ul aria-label="Найденные теги" className="flex flex-wrap gap-1.5">
          {options.map((option) => (
            <li key={option.id} className="min-w-0 max-w-full">
              <Button type="button" size="sm" variant="outline" disabled={disabled}
                className="h-auto min-h-7 whitespace-normal rounded-full px-2.5 lowercase"
                onClick={() => {
                  setSelected((current) => [...current, option]);
                  setQuery("");
                }}
              >
                {option.title}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {canCreate ? <Button type="button" size="sm" variant="outline" disabled={disabled}
        className="h-auto min-h-7 justify-self-start whitespace-normal rounded-full px-2.5"
        onClick={() => { setNewTitles(current => [...current, newTitle]); setQuery(""); }}>
        <Plus aria-hidden="true" className="size-3.5" />Создать «{newTitle}»
      </Button> : null}
      {newTitles.map(title => <span key={title} className="inline-flex min-w-0 max-w-full items-center gap-1 justify-self-start rounded-full bg-stone-200/80 py-0.5 pl-2.5 pr-1 text-xs lowercase text-stone-800">
        <input type="hidden" name="newTagTitles" value={title} />
        <span className="break-words">{title}</span>
        <Button type="button" size="icon" variant="ghost" className="size-6 shrink-0 rounded-full"
          aria-label={`Убрать тег «${title}»`} disabled={disabled}
          onClick={() => setNewTitles(current => current.filter(value => value !== title))}>
          <X aria-hidden="true" className="size-3.5" />
        </Button>
      </span>)}
      {result?.error ? <p role="alert" className="text-xs text-red-700">{result.error}</p>
        : result && !options.length && !canCreate ? <p role="status" className="text-xs text-stone-500">Нет тегов для добавления.</p> : null}
      {selected.length ? (
        <ul aria-label="Выбранные теги" className="flex flex-wrap gap-1.5">
          {selected.map((tag) => (
            <li key={tag.id} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-stone-200/80 py-0.5 pl-2.5 pr-1 text-xs lowercase text-stone-800">
              <input type="hidden" name="tagIds" value={tag.id} />
              <span className="break-words">{tag.title}</span>
              <Button type="button" size="icon" variant="ghost" className="size-6 shrink-0 rounded-full"
                aria-label={`Убрать тег «${tag.title}»`} disabled={disabled}
                onClick={() => setSelected((current) => current.filter((option) => option.id !== tag.id))}
              >
                <X aria-hidden="true" className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
