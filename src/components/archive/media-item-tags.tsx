"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Plus, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ArchiveTooltip } from "@/components/ui/archive-tooltip";
import { MEDIA_IDENTITY_FONT_CLASS_NAME } from "@/lib/media/carrier-frame";
import { SearchInput } from "@/components/ui/search-input";
import { changeMediaItemTagAction } from "@/app/media/tag-actions";
import { normalizeSearchText } from "@/lib/search/normalize";
import { useTagSearch } from "@/lib/tags/use-tag-search";
import type { VisibleMediaItemTag } from "@/lib/tags/model";


export function MediaItemTagList({ tags, canAssign, isPending, onChange }: {
  tags: VisibleMediaItemTag[]; canAssign: boolean; isPending: boolean;
  onChange: (tagId: number, remove: boolean) => void;
}) {
  return <>{[...tags].sort((a, b) => Number(b.isPublic) - Number(a.isPublic)).map(tag => {
    const href = `/archive?tag=${encodeURIComponent(tag.code)}`;
    const privateClassName = tag.isPublic ? "" : "border border-dashed border-stone-400/60";
    const ActionIcon = tag.isMine ? X : Plus;
    return <span key={tag.id} className={`inline-flex min-h-7 max-w-full min-w-0 items-center rounded-full bg-[var(--archive-bg-end)] text-xs font-medium lowercase leading-5 text-stone-100 transition-colors hover:bg-[var(--archive-bg-start)] hover:text-white ${privateClassName}`}>
      <Link className="flex min-w-0 items-center break-words rounded-l-full px-2.5 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" href={href}>{tag.title}</Link>
      {tag.isEditorial ? <ArchiveTooltip label="Выбор редакции" className="mr-2 inline-flex" portal>
        <span tabIndex={0} aria-label="Выбор редакции" className="inline-flex rounded-sm focus-visible:outline focus-visible:outline-2"><Star aria-hidden="true" className="size-3 fill-current" /></span>
      </ArchiveTooltip> : null}
      {canAssign && !tag.isEditorial ? <ArchiveTooltip label={tag.isMine ? "Удалить" : "Поддержать"} className="inline-flex shrink-0" portal>
        <button type="button" className="size-7 shrink-0 cursor-pointer rounded-full text-inherit focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50" disabled={isPending} aria-label={`${tag.isMine ? "Удалить своё назначение" : "Добавить тег"}: ${tag.title}`} onClick={() => onChange(tag.id, tag.isMine)}><ActionIcon aria-hidden="true" className="mx-auto size-3" /></button>
      </ArchiveTooltip> : null}
    </span>;
  })}</>;
}

export function MediaItemTags({ tags, mediaItemCode, canAssign }: {
  tags: VisibleMediaItemTag[]; mediaItemCode: string; canAssign: boolean;
}) {
  const [tagState, setTagState] = useState({ source: tags, items: tags });
  // Accept new server data, while applying successful actions without a refresh.
  if (tagState.source !== tags) setTagState({ source: tags, items: tags });
  const visibleTags = tagState.source === tags ? tagState.items : tags;
  const [isAdding, setIsAdding] = useState(false);
  const [query, setQuery] = useState("");
  const search = useTagSearch(isAdding ? query : "");
  const options = search?.items ?? [];
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  function change(input: { tagId?: number; title?: string; remove?: boolean }) {
    startTransition(async () => {
      try {
        const result = await changeMediaItemTagAction({ ...input, mediaItemCode });
        setError(result.error);
        if (result.tags) {
          setTagState({ source: tags, items: result.tags });
          setQuery("");
          setIsAdding(false);
        }
      } catch {
        setError("Не удалось изменить назначение тега.");
      }
    });
  }
  function closeTagSearch() {
    setIsAdding(false);
    setQuery("");
    setError(null);
  }

  const unavailableIds = new Set(visibleTags.filter(tag => tag.isMine || tag.isEditorial).map(tag => tag.id));
  const addTagButton = canAssign ? (
    <ArchiveTooltip label="Добавить тег" side="bottom">
      <Button type="button" size="icon" className="size-5 rounded-full bg-[var(--archive-bg-end)] text-white hover:bg-[var(--archive-bg-start)]" disabled={isPending} aria-label="Добавить тег" aria-expanded={isAdding} onClick={isAdding ? closeTagSearch : () => setIsAdding(true)}>
        <span aria-hidden="true" className="grid size-2.5 place-items-center">
          <span className="col-start-1 row-start-1 h-0.5 w-2.5 bg-current" />
          <span className="col-start-1 row-start-1 h-2.5 w-0.5 bg-current" />
        </span>
      </Button>
    </ArchiveTooltip>
  ) : null;
  return <section className="grid min-w-0 gap-1 text-sm leading-6 text-stone-800 wrap-anywhere" aria-label="Теги">
    <div className="flex items-center gap-2">
      <h3 className={`text-xs font-semibold uppercase leading-6 text-stone-600 ${MEDIA_IDENTITY_FONT_CLASS_NAME}`}>Теги</h3>
      {addTagButton}
    </div>
    {visibleTags.length > 0 ? (
      <div className="flex flex-wrap items-center gap-1.5">
        <MediaItemTagList tags={visibleTags} canAssign={canAssign} isPending={isPending} onChange={(tagId, remove) => change({ tagId, remove })} />
      </div>
    ) : null}
    {canAssign && isAdding ? <div className="grid w-full gap-2 py-3">
      <SearchInput
        aria-label="Найти тег"
        placeholder="Название тега"
        maxLength={80}
        value={query}
        onChange={event => { setQuery(event.target.value); setError(null); }}
        disabled={isPending}
        onClose={closeTagSearch}
        closeLabel="Закрыть добавление тега"
      />
      {query.trim() ? <ul className="flex flex-wrap gap-1.5" aria-label="Найденные теги">
        {options.filter(option => !unavailableIds.has(option.id)).map(option => <li key={option.id}><Button variant="ghost" size="sm" type="button" className="h-auto min-w-0 rounded-full bg-stone-500/15 px-2.5 py-1 text-left text-xs font-medium lowercase leading-5 whitespace-normal text-stone-600 hover:bg-stone-500/25 hover:text-stone-900" disabled={isPending} onClick={() => change({ tagId: option.id })}>{option.title}</Button></li>)}
        {!options.some(option => normalizeSearchText(option.title) === normalizeSearchText(query)) ? <li className="min-w-0">
          <Button
            variant="ghost"
            size="sm"
            type="button"
            className="h-auto min-h-11 max-w-full touch-manipulation gap-1 rounded-full bg-stone-500/15 px-2.5 py-1 text-left text-xs font-medium lowercase leading-5 whitespace-normal text-stone-600 hover:bg-stone-500/25 hover:text-stone-900 sm:min-h-7 [&_svg]:size-3"
            disabled={isPending}
            aria-label={`Создать тег «${query.trim()}» и добавить`}
            onPointerDown={event => {
              // Keep the iOS keyboard from moving the button before click.
              if (event.pointerType === "touch") event.preventDefault();
            }}
            onClick={() => change({ title: query })}
          >
            <span className="min-w-0 break-words">{query.trim()}</span>
            <Plus aria-hidden="true" />
          </Button>
        </li> : null}
      </ul> : null}
    </div> : null}
    {error || search?.error ? <p role="alert" className="text-xs text-red-700">{error ?? search?.error}</p> : null}
  </section>;
}
