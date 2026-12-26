"use client";

import { PUBLICATION_STATUS_LABELS } from "@/lib/media/publication-status";
import { SearchInput } from "@/components/ui/search-input";

import { useCallback, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Select } from "@/components/ui/form";
import {
  isAuthorOnlyCatalogSort,
  type CatalogSort,
  type MediaTypeFilter,
} from "@/app/media-items-catalog-logic";
import { getMediaTypeLabel, type MediaType, type MediaTypeOption } from "@/lib/media/types";
import type { AdminMediaSort } from "@/lib/media/admin-editorial-summary";
import { useDebouncedSearchDraft } from "@/lib/common/use-debounced-search-draft";

type AdminMediaFiltersFormProps = {
  availableMediaTypes: Array<{
    count: number;
    mediaType: MediaType;
  }>;
  authorFilter: number | null;
  authors: Array<{
    id: number;
    name: string;
  }>;
  mediaCarrierFilter: number | null;
  mediaCarriers: Array<{
    id: number;
    mediaTypes: MediaType[];
    name: string;
  }>;
  mediaTypeFilter: MediaTypeFilter;
  metadataFilter: "absent" | "missing" | null;
  mediaTypes: MediaTypeOption[];
  searchQuery: string;
  status?: "published" | "private";
  seriesBinding: "missing" | null;
  sort: AdminMediaSort;
  totalCount: number;
};

const SORT_LABELS: Record<CatalogSort, string> = {
  title: "По названию",
  created_at: "По дате добавления",
  release_year: "По году",
  average_score: "По средней оценке",
  ratings_count: "По количеству оценок",
  my_rating_score: "По моей оценке",
  my_rating_date: "По дате оценки",
  my_first_experience_year: "По году знакомства",
};

function updateFilterParam(
  searchParams: URLSearchParams,
  key: string,
  value: string,
  emptyValue: string,
) {
  if (value === emptyValue || value.trim() === "") {
    searchParams.delete(key);
    return;
  }

  searchParams.set(key, value);
}

export function AdminMediaFiltersForm({
  availableMediaTypes,
  authorFilter,
  authors,
  mediaCarrierFilter,
  mediaCarriers,
  mediaTypeFilter,
  metadataFilter,
  mediaTypes,
  searchQuery,
  status,
  seriesBinding,
  sort,
  totalCount,
}: AdminMediaFiltersFormProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const replaceFilters = useCallback(
    (nextFilters: {
      author?: number | null;
      carrier?: number | null;
      metadataFilter?: "absent" | "missing" | null;
      q?: string;
      status?: string;
      seriesBinding?: "missing" | null;
      sort?: AdminMediaSort;
      type?: MediaTypeFilter;
    }) => {
      const nextSearchParams = new URLSearchParams(searchParams.toString());

      nextSearchParams.delete("updated");
      nextSearchParams.delete("deleted");
      nextSearchParams.delete("error");
      nextSearchParams.delete("page");

      if (nextFilters.q !== undefined) {
        updateFilterParam(nextSearchParams, "q", nextFilters.q, "");
      }

      if (nextFilters.author !== undefined) {
        updateFilterParam(
          nextSearchParams,
          "author",
          nextFilters.author ? String(nextFilters.author) : "",
          "",
        );
      }

      if (nextFilters.type !== undefined) {
        updateFilterParam(nextSearchParams, "type", nextFilters.type, "all");
        nextSearchParams.delete("carrier");
      }

      if (nextFilters.carrier !== undefined) {
        updateFilterParam(
          nextSearchParams,
          "carrier",
          nextFilters.carrier ? String(nextFilters.carrier) : "",
          "",
        );
      }

      if (nextFilters.status !== undefined) {
        updateFilterParam(nextSearchParams, "status", nextFilters.status, "all");
      }

      if (nextFilters.sort !== undefined) {
        updateFilterParam(nextSearchParams, "sort", nextFilters.sort, "title");
      }

      if (nextFilters.metadataFilter !== undefined) {
        updateFilterParam(nextSearchParams, "metadata", nextFilters.metadataFilter ?? "", "");
      }
      if (nextFilters.seriesBinding !== undefined) {
        updateFilterParam(nextSearchParams, "seriesBinding", nextFilters.seriesBinding ?? "", "");
      }

      const queryString = nextSearchParams.toString();

      if (queryString === searchParams.toString()) {
        return;
      }

      startTransition(() => {
        router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
      });
    },
    [pathname, router, searchParams],
  );
  const {
    draft: search,
    resetDraft: resetSearch,
    setDraft: setSearch,
  } = useDebouncedSearchDraft({
    searchQuery,
    onSearch: (query) => replaceFilters({ q: query }),
  });

  function resetFilters() {
    resetSearch();
    startTransition(() => {
      router.replace(pathname, { scroll: false });
    });
  }

  const availableMediaCarriers =
    mediaTypeFilter === "all"
      ? []
      : mediaCarriers.filter((carrier) => carrier.mediaTypes.includes(mediaTypeFilter));

  return (
    <div className="grid gap-4 rounded-lg border border-stone-200 bg-white p-4">
      <SearchInput
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Название или оригинал"
        aria-label="Поиск записей"
      />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Select
          value={mediaTypeFilter}
          onChange={(event) => replaceFilters({ type: event.target.value as MediaTypeFilter })}
          aria-label="Фильтр по типу медиа"
        >
          <option value="all">Все типы ({totalCount})</option>
          {availableMediaTypes.map(({ mediaType, count }) => (
            <option key={mediaType} value={mediaType}>
              {getMediaTypeLabel(mediaType, mediaTypes)} ({count})
            </option>
          ))}
        </Select>

        <Select
          value={mediaCarrierFilter ? String(mediaCarrierFilter) : ""}
          onChange={(event) =>
            replaceFilters({
              carrier: event.target.value ? Number(event.target.value) : null,
            })
          }
          disabled={mediaTypeFilter === "all" || availableMediaCarriers.length === 0}
          aria-label="Фильтр по носителю"
        >
          <option value="">
            {mediaTypeFilter === "all"
              ? "Сначала тип медиа"
              : availableMediaCarriers.length === 0
                ? "Носителей нет"
                : "Все носители"}
          </option>
          {availableMediaCarriers.map((carrier) => (
            <option key={carrier.id} value={carrier.id}>
              {carrier.name}
            </option>
          ))}
        </Select>

        <Select
          value={authorFilter ? String(authorFilter) : ""}
          onChange={(event) =>
            replaceFilters({
              author: event.target.value ? Number(event.target.value) : null,
            })
          }
          aria-label="Фильтр по автору"
        >
          <option value="">Все авторы</option>
          {authors.map((author) => (
            <option key={author.id} value={author.id}>
              {author.name}
            </option>
          ))}
        </Select>

        <Select
          value={status ?? "all"}
          onChange={(event) => replaceFilters({ status: event.target.value })}
          aria-label="Фильтр по статусу публикации"
        >
          <option value="all">Все статусы</option>
          <option value="published">{PUBLICATION_STATUS_LABELS.published}</option>
          <option value="private">{PUBLICATION_STATUS_LABELS.private}</option>
        </Select>

        <Select
          value={metadataFilter ?? "all"}
          onChange={(event) => replaceFilters({ metadataFilter: event.target.value === "all" ? null : event.target.value as "absent" | "missing" })}
          aria-label="Фильтр по метаданным"
        >
          <option value="all">Все метаданные</option>
          <option value="absent">Метаданные отсутствуют</option>
          <option value="missing">Метаданные не найдены</option>
        </Select>

        <Select value={seriesBinding ?? "all"}
          onChange={(event) => replaceFilters({ seriesBinding: event.target.value === "missing" ? "missing" : null })}
          aria-label="Фильтр по привязке к серии">
          <option value="all">Все привязки к сериям</option>
          <option value="missing">Нет привязки к серии</option>
        </Select>

        <Select
          value={sort}
          onChange={(event) => replaceFilters({ sort: event.target.value as AdminMediaSort })}
          aria-label="Сортировка записей"
        >
          {Object.entries(SORT_LABELS).map(([value, label]) => {
            const optionSort = value as CatalogSort;

            return isAuthorOnlyCatalogSort(optionSort) ? null : (
              <option key={value} value={value}>
                {label}
              </option>
            );
          })}
          <option value="editorial_attempted_at">По последней попытке AI</option>
        </Select>

        <button
          type="button"
          onClick={resetFilters}
          className="flex h-10 items-center justify-center rounded-md border border-stone-200 bg-white px-4 text-sm font-medium text-stone-600 transition-colors hover:border-stone-400 hover:text-stone-950"
        >
          Сбросить
        </button>
      </div>
    </div>
  );
}
