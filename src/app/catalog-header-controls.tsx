"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CalendarCheck,
  ChevronDown,
  Check,
  History,
  Heart,
  Library,
  Search,
  Star,
  X,
} from "lucide-react";

import { ArchiveSelect } from "@/components/ui/archive-select";
import { ArchiveTooltip } from "@/components/ui/archive-tooltip";
import { startRouteTransitionProgress } from "@/components/ui/route-transition-progress";
import { useDebouncedSearchDraft } from "@/lib/common/use-debounced-search-draft";
import type {
  AuthorRatingFilter,
  CatalogSort,
  CatalogYearFilter,
  CatalogYearMode,
  MediaTypeFilter,
} from "./media-items-catalog-logic";
import {
  DEFAULT_CATALOG_SORT,
  DEFAULT_CATALOG_SORT_DIRECTIONS,
  isAuthorOnlyCatalogSort,
  type CatalogSortDirection,
} from "./media-items-catalog-logic";

type CatalogHeaderControlsProps = {
  authorRatingFilter: AuthorRatingFilter;
  currentAuthor: boolean;
  mediaTypeFilter: MediaTypeFilter;
  minReleaseYear: number | null;
  ratingSubject: boolean;
  ratedByAuthor: boolean;
  searchQuery: string;
  sort: CatalogSort;
  sortDirection: CatalogSortDirection;
  yearFilter: CatalogYearFilter;
  yearMode: CatalogYearMode;
};

type YearSelectValue = "all" | `${number}`;

const CATALOG_SORT_LABELS: Record<CatalogSort, string> = {
  created_at: "Дата добавления",
  title: "Название",
  release_year: "Год выпуска",
  average_score: "Средняя оценка",
  ratings_count: "Количество оценок",
  my_rating_score: "Моя оценка",
  my_rating_date: "Дата оценки",
  my_first_experience_year: "Год знакомства",
};

const AUTHOR_RATING_FILTER_LABELS: Record<AuthorRatingFilter, string> = {
  all: "Все",
  rated: "С моей оценкой",
  wanted: "Желаемое",
  unmarked: "Без моей оценки",
};

const AUTHOR_RATING_FILTER_ICONS: Record<AuthorRatingFilter, React.ReactNode> = {
  all: <Library className="size-4" />,
  rated: <Check className="size-4" />,
  wanted: <Heart className="size-4" />,
  unmarked: <X className="size-4" />,
};

const CATALOG_YEAR_MODE_LABELS: Record<CatalogYearMode, string> = {
  release: "Год выхода",
  experience: "Год знакомства",
  rating: "Год оценки",
};

const CATALOG_YEAR_MODE_ICONS: Record<CatalogYearMode, React.ReactNode> = {
  release: <Calendar className="size-4" />,
  experience: <History className="size-4" />,
  rating: <Star className="size-4" />,
};

const CATALOG_YEAR_MODES = ["release", "experience", "rating"] as const;

function getSortTooltip(sort: CatalogSort) {
  return `Сортировка: ${CATALOG_SORT_LABELS[sort].toLowerCase()}`;
}

function getSortDirectionLabel(direction: CatalogSortDirection) {
  return direction === "asc" ? "по возрастанию" : "по убыванию";
}

function getOppositeSortDirection(direction: CatalogSortDirection): CatalogSortDirection {
  return direction === "asc" ? "desc" : "asc";
}

function getFiltersTooltip(
  authorRatingFilter: AuthorRatingFilter,
  yearFilter: CatalogYearFilter,
  yearMode: CatalogYearMode,
  currentAuthor: boolean,
) {
  const activeParts = [];

  if (currentAuthor && authorRatingFilter !== "all") {
    activeParts.push(AUTHOR_RATING_FILTER_LABELS[authorRatingFilter].toLowerCase());
  }

  if (yearFilter !== null) {
    activeParts.push(getYearFilterTooltip(yearFilter, yearMode).toLowerCase());
  }

  return activeParts.length > 0 ? `Фильтры: ${activeParts.join(", ")}` : "Фильтры";
}

function getYearFilterTooltip(yearFilter: CatalogYearFilter, yearMode: CatalogYearMode) {
  const yearLabel = yearFilter === null ? "все годы" : String(yearFilter);

  return `${CATALOG_YEAR_MODE_LABELS[yearMode]}: ${yearLabel}`;
}

function getYearOptions(yearFilter: CatalogYearFilter, minReleaseYear: number | null) {
  const currentYear = new Date().getFullYear();
  const firstYear = Math.min(minReleaseYear ?? currentYear, currentYear);
  const years = Array.from(
    { length: currentYear - firstYear + 1 },
    (_, index) => currentYear - index,
  );

  if (yearFilter !== null && !years.includes(yearFilter)) {
    years.push(yearFilter);
    years.sort((left, right) => right - left);
  }

  return [
    {
      value: "all" as const,
      label: "Все годы",
      icon: <CalendarCheck className="size-4" />,
    },
    ...years.map((year) => ({
      value: String(year) as YearSelectValue,
      label: String(year),
      icon: <Calendar className="size-4" />,
    })),
  ];
}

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

export function CatalogHeaderControls({
  authorRatingFilter,
  currentAuthor,
  mediaTypeFilter,
  minReleaseYear,
  ratingSubject,
  ratedByAuthor,
  searchQuery,
  sort,
  sortDirection,
  yearFilter,
  yearMode,
}: CatalogHeaderControlsProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [openSelect, setOpenSelect] = useState<"filters" | "sort" | null>(null);
  const [filtersMenuTop, setFiltersMenuTop] = useState<number | null>(null);
  const [, startTransition] = useTransition();
  const filtersMenuId = useId();
  const filtersRootRef = useRef<HTMLDivElement>(null);
  const sortOptions = Object.entries(CATALOG_SORT_LABELS).filter(
    ([value]) => (
      (ratingSubject || !isAuthorOnlyCatalogSort(value as CatalogSort))
      && (!ratedByAuthor || value !== "my_first_experience_year")
    ),
  ).map(([value, label]) => [
    value,
    ratedByAuthor && value === "my_rating_score" ? "Оценка пользователя" : label,
  ] as const);
  const yearModeOptions = ratedByAuthor
    ? CATALOG_YEAR_MODES.filter((mode) => mode !== "experience")
    : CATALOG_YEAR_MODES;
  const hasActiveFilters =
    (currentAuthor && authorRatingFilter !== "all") || yearFilter !== null;

  const replaceFilters = useCallback(
    (nextFilters: {
      mine?: AuthorRatingFilter;
      q?: string;
      sort?: CatalogSort;
      sortDirection?: CatalogSortDirection;
      year?: CatalogYearFilter;
      yearMode?: CatalogYearMode;
    }) => {
      const nextSearchParams = new URLSearchParams(searchParams.toString());
      const nextSort = nextFilters.sort ?? sort;
      const nextSortDirection =
        nextFilters.sortDirection ??
        (nextFilters.sort && nextFilters.sort !== sort
          ? DEFAULT_CATALOG_SORT_DIRECTIONS[nextFilters.sort]
          : sortDirection);
      const nextYearFilter =
        nextFilters.year !== undefined ? nextFilters.year : yearFilter;
      const nextYearMode =
        nextYearFilter === null
          ? "release"
          : nextFilters.yearMode !== undefined
            ? nextFilters.yearMode
            : yearMode;

      nextSearchParams.delete("page");

      if (mediaTypeFilter !== "all") {
        nextSearchParams.set("type", mediaTypeFilter);
      }

      if (nextFilters.q !== undefined) {
        nextSearchParams.delete("series");
        nextSearchParams.delete("seriesChildren");
        nextSearchParams.delete("genre");
        nextSearchParams.delete("tag");
        nextSearchParams.delete("creator");
        nextSearchParams.delete("creatorRole");
        nextSearchParams.delete("creatorScope");
        nextSearchParams.delete("ratedBy");
        nextSearchParams.delete("compare");
        updateFilterParam(nextSearchParams, "q", nextFilters.q, "");
      }

      if (nextFilters.sort !== undefined) {
        updateFilterParam(nextSearchParams, "sort", nextFilters.sort, DEFAULT_CATALOG_SORT);
      }

      if (nextFilters.sort !== undefined || nextFilters.sortDirection !== undefined) {
        updateFilterParam(
          nextSearchParams,
          "dir",
          nextSortDirection,
          DEFAULT_CATALOG_SORT_DIRECTIONS[nextSort],
        );
      }

      if (nextFilters.mine !== undefined) {
        nextSearchParams.delete("wantedBy");
        updateFilterParam(nextSearchParams, "mine", nextFilters.mine, "all");
      }

      if (nextFilters.year !== undefined) {
        updateFilterParam(
          nextSearchParams,
          "year",
          nextFilters.year === null ? "" : String(nextFilters.year),
          "",
        );
      }

      if (nextFilters.year !== undefined || nextFilters.yearMode !== undefined) {
        updateFilterParam(nextSearchParams, "yearMode", nextYearMode, "release");
      }

      const queryString = nextSearchParams.toString();

      if (queryString === searchParams.toString()) {
        return;
      }

      startRouteTransitionProgress();
      startTransition(() => {
        router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
      });
    },
    [mediaTypeFilter, pathname, router, searchParams, sort, sortDirection, yearFilter, yearMode],
  );
  const handleSearch = useCallback(
    (query: string) => {
      const normalizedQuery = query.trim();
      const currentUrlQuery = searchParams.get("q")?.trim() ?? "";

      if (normalizedQuery === currentUrlQuery && normalizedQuery !== searchQuery) {
        startRouteTransitionProgress();
        startTransition(() => {
          router.refresh();
        });
        return;
      }

      replaceFilters({ q: query });
    },
    [replaceFilters, router, searchParams, searchQuery],
  );
  const { draft: search, setDraft: setSearch } = useDebouncedSearchDraft({
    searchQuery,
    onSearch: handleSearch,
  });

  useEffect(() => {
    if (openSelect !== "filters") {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;

      if (!(target instanceof Node) || filtersRootRef.current?.contains(target)) {
        return;
      }

      const targetElement = target instanceof Element ? target : target.parentElement;

      if (targetElement?.closest("[data-archive-select-menu]")) {
        return;
      }

      setOpenSelect(null);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenSelect(null);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openSelect]);

  useLayoutEffect(() => {
    if (openSelect !== "filters") return;

    function updateFiltersMenuTop() {
      const triggerRect = filtersRootRef.current?.getBoundingClientRect();
      if (triggerRect) setFiltersMenuTop(triggerRect.bottom + 8);
    }

    updateFiltersMenuTop();
    window.addEventListener("resize", updateFiltersMenuTop);
    window.addEventListener("scroll", updateFiltersMenuTop, true);
    window.visualViewport?.addEventListener("resize", updateFiltersMenuTop);
    window.visualViewport?.addEventListener("scroll", updateFiltersMenuTop);

    return () => {
      window.removeEventListener("resize", updateFiltersMenuTop);
      window.removeEventListener("scroll", updateFiltersMenuTop, true);
      window.visualViewport?.removeEventListener("resize", updateFiltersMenuTop);
      window.visualViewport?.removeEventListener("scroll", updateFiltersMenuTop);
    };
  }, [openSelect]);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_2.25rem_2.25rem] items-center gap-2 overflow-visible lg:flex lg:flex-nowrap lg:justify-end">
      <label className="sr-only" htmlFor="header-catalog-search">
        Поиск по архиву
      </label>
      <div className="relative min-w-0 w-full sm:w-56 sm:justify-self-start lg:w-60 lg:flex-none">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 lg:left-3 -translate-y-1/2 text-stone-500" />
        <input
          id="header-catalog-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="archive-control-surface archive-search-input h-9 min-w-0 w-full appearance-none rounded-md border border-stone-300/80 pl-7 pr-9 lg:pl-9 text-[17px] placeholder-shown:pr-1 lg:text-[13px] text-stone-950 shadow-[inset_0_1px_1px_rgba(68,64,60,0.08)] outline-none placeholder:text-stone-500 focus:border-stone-700"
          placeholder="Поиск по архиву"
        />
        {search ? (
          <ArchiveTooltip
            className="absolute right-2 top-1/2 -translate-y-1/2"
            label="Сбросить поиск"
            side="bottom"
          >
            <button
              type="button"
              onClick={() => setSearch("")}
              className="grid size-5 place-items-center rounded-md text-stone-500 transition-colors hover:bg-stone-200/70 hover:text-stone-950"
              aria-label="Сбросить поиск"
            >
              <X className="size-3.5" />
            </button>
          </ArchiveTooltip>
        ) : null}
      </div>

      <ArchiveTooltip
        label={
          openSelect === "filters"
            ? ""
            : getFiltersTooltip(authorRatingFilter, yearFilter, yearMode, currentAuthor)
        }
        side="bottom"
      >
        <div ref={filtersRootRef} className="relative min-w-0">
          <button
            type="button"
            aria-label={getFiltersTooltip(authorRatingFilter, yearFilter, yearMode, currentAuthor)}
            aria-haspopup="menu"
            aria-expanded={openSelect === "filters"}
            aria-controls={filtersMenuId}
            onClick={() => setOpenSelect(openSelect === "filters" ? null : "filters")}
            className={`archive-control-surface relative inline-flex h-9 w-9 items-center justify-center rounded-full border font-mono text-xs uppercase tracking-[0.12em] shadow-[inset_0_1px_1px_rgba(68,64,60,0.08)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950 ${
              hasActiveFilters
                ? "border-red-900/50 bg-red-900/10 text-red-950 hover:border-red-900 hover:bg-red-900/15"
                : "border-stone-300/80 text-stone-700 hover:border-stone-700 hover:bg-stone-50"
            }`}
          >
            {yearFilter === null ? <Library className="size-4" /> : <Calendar className="size-4" />}
            {hasActiveFilters ? (
              <span
                aria-hidden="true"
                className="absolute right-0 top-0 size-2.5 rounded-full bg-red-700 shadow-sm"
              />
            ) : null}
            <ChevronDown className="sr-only" />
          </button>

          {openSelect === "filters" ? (
            <div
              id={filtersMenuId}
              role="menu"
              className="archive-catalog-filter-menu z-[80] rounded-md border border-stone-300 bg-stone-50 p-2 shadow-lg"
              style={filtersMenuTop === null ? undefined : {
                "--archive-catalog-filter-menu-top": `${filtersMenuTop}px`,
              } as CSSProperties}
            >
              {currentAuthor ? (
                <div className="grid">
                  {Object.entries(AUTHOR_RATING_FILTER_LABELS).filter(([value]) => value !== "wanted").map(([value, label]) => {
                    const filter = value as AuthorRatingFilter;
                    const selected = authorRatingFilter === filter;

                    return (
                      <button
                        key={filter}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onClick={() => {
                          replaceFilters({ mine: filter });
                          setOpenSelect(null);
                        }}
                        className={`flex h-9 w-full items-center gap-2 rounded-sm px-2.5 text-left font-mono text-xs uppercase tracking-[0.1em] transition-colors ${
                          selected
                            ? "bg-red-900/10 text-stone-950"
                            : "text-stone-700 hover:bg-stone-200/60 hover:text-stone-950"
                        }`}
                      >
                        <span className="grid size-4 shrink-0 place-items-center text-stone-600">
                          {AUTHOR_RATING_FILTER_ICONS[filter]}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        <Check
                          className={`size-3.5 shrink-0 text-red-900 ${
                            selected ? "opacity-100" : "opacity-0"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <div className={currentAuthor ? "mt-2 border-t border-stone-300/70 pt-2" : ""}>
                <div className="flex min-w-0 items-center gap-1.5">
                  <ArchiveSelect
                    ariaLabel={getYearFilterTooltip(yearFilter, yearMode)}
                    className="min-w-0 flex-1"
                    options={getYearOptions(yearFilter, minReleaseYear)}
                    triggerClassName="w-full min-w-0"
                    value={yearFilter === null ? "all" : String(yearFilter)}
                    onChange={(nextYear) =>
                      replaceFilters({ year: nextYear === "all" ? null : Number(nextYear) })
                    }
                  />
                  {ratingSubject && yearFilter !== null ? (
                    <div className="flex shrink-0 items-center gap-1 rounded-md border border-stone-300/80 bg-stone-50/60 p-0.5 shadow-[inset_0_1px_1px_rgba(68,64,60,0.08)]">
                      {yearModeOptions.map((mode) => {
                        const isSelected = yearMode === mode;
                        const label = CATALOG_YEAR_MODE_LABELS[mode];

                        return (
                          <ArchiveTooltip key={mode} label={label} side="bottom">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.currentTarget.blur();
                                replaceFilters({ yearMode: mode });
                              }}
                              className={`grid size-8 place-items-center rounded-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950 ${
                                isSelected
                                  ? "bg-red-900/12 text-red-950"
                                  : "text-stone-600 hover:bg-stone-200/70 hover:text-stone-950"
                              }`}
                              aria-label={label}
                              aria-pressed={isSelected}
                            >
                              {CATALOG_YEAR_MODE_ICONS[mode]}
                            </button>
                          </ArchiveTooltip>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </ArchiveTooltip>

      <ArchiveTooltip
        label={
          openSelect === "sort"
            ? ""
            : `${getSortTooltip(sort)}, ${getSortDirectionLabel(sortDirection)}`
        }
        side="bottom"
      >
        <ArchiveSelect
          ariaLabel={`${getSortTooltip(sort)}, ${getSortDirectionLabel(sortDirection)}`}
          compact
          menuClassName="archive-catalog-sort-menu border-stone-300 p-2 shadow-lg"
          onOpenChange={(isOpen) => setOpenSelect(isOpen ? "sort" : null)}
          options={sortOptions.map(([value, label]) => {
            const optionSort = value as CatalogSort;
            const direction =
              optionSort === sort
                ? sortDirection
                : DEFAULT_CATALOG_SORT_DIRECTIONS[optionSort];

            return {
              value: optionSort,
              label,
              icon:
                direction === "asc" ? (
                  <ArrowUp aria-label="По возрастанию" className="size-4" />
                ) : (
                  <ArrowDown aria-label="По убыванию" className="size-4" />
                ),
            };
          })}
          value={sort}
          onChange={(nextSort) => replaceFilters({ sort: nextSort })}
          onIconClick={(nextSort) => {
            const currentDirection =
              nextSort === sort ? sortDirection : DEFAULT_CATALOG_SORT_DIRECTIONS[nextSort];

            replaceFilters({
              sort: nextSort,
              sortDirection: getOppositeSortDirection(currentDirection),
            });
          }}
        />
      </ArchiveTooltip>
    </div>
  );
}
