"use client";

import { BggAttribution } from "@/components/ui/bgg-attribution";
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";

import { ArchiveToasts, type ArchiveToast } from "@/components/ui/archive-toasts";
import { cn } from "@/lib/common/utils";
import { ImageWithFallback } from "@/components/ui/image-with-fallback";
import {
  COVER_REQUEST_ERROR_MESSAGES,
  isCoverRequestError,
  type CoverRequestError,
} from "@/lib/covers/provider-errors";
import type { SignedMediaTitleCandidate } from "@/lib/covers/types";

const TITLE_SEARCH_DELAY_MS = 500;
const MIN_TITLE_SEARCH_LENGTH = 2;

type MediaTitleCandidatesResponse = {
  candidates?: SignedMediaTitleCandidate[];
  error?:
    | "author-rate-limit"
    | "provider-daily-limit"
    | "provider-rate-limit"
    | "provider-unavailable"
    | "rate-limit-unavailable";
};

type MediaTitleCandidatePickerProps = {
  disabled?: boolean;
  mediaType: string;
  onSelect: (candidate: SignedMediaTitleCandidate) => void;
  query: string;
  musicSearchMode?: "work";
};

function getCandidateMeta(candidate: SignedMediaTitleCandidate) {
  return [
    candidate.subtitle?.trim() || null,
    candidate.releaseYear ? String(candidate.releaseYear) : null,
    candidate.provider,
  ]
    .filter(Boolean)
    .join(" · ");
}

function hasTitleSearchInput(input: { mediaType: string; query: string }) {
  return (
    input.mediaType.trim().length > 0 &&
    input.query.trim().length >= MIN_TITLE_SEARCH_LENGTH
  );
}

export function MediaTitleCandidatePicker({
  disabled = false,
  mediaType,
  onSelect,
  query,
  musicSearchMode,
}: MediaTitleCandidatePickerProps) {
  const [photos, setPhotos] = useState<Record<string, { url: string } | null>>({});
  const [candidates, setCandidates] = useState<SignedMediaTitleCandidate[]>([]);
  const [candidateSearchKey, setCandidateSearchKey] = useState("");
  const [suppressedSearchKey, setSuppressedSearchKey] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<{
    code: CoverRequestError;
    searchKey: string;
  } | null>(null);
  const [status, setStatus] = useState<
    "idle" | "loading" | "empty" | "error" | "limited" | "unavailable"
  >("idle");
  const searchInput = useMemo(
    () => ({
      mediaType,
      query: query.trim(),
      musicSearchMode,
    }),
    [mediaType, query, musicSearchMode],
  );
  const searchKey = useMemo(() => JSON.stringify(searchInput), [searchInput]);
  const canSearch = !disabled && hasTitleSearchInput(searchInput);
  const shouldSuppressSearch = suppressedSearchKey === searchKey;
  const visibleSearchError =
    canSearch && !shouldSuppressSearch && searchError?.searchKey === searchKey
      ? searchError
      : null;
  const visibleCandidates =
    canSearch && !shouldSuppressSearch && candidateSearchKey === searchKey
      ? candidates
      : [];
  const hasVisibleGoogleBooksCandidates = visibleCandidates.some(
    (candidate) => candidate.provider === "google-books",
  );
  const isPreparingSearch =
    canSearch &&
    !shouldSuppressSearch &&
    candidateSearchKey !== searchKey &&
    status !== "loading";
  const isSearching = status === "loading" || isPreparingSearch;

  useEffect(() => {
    if (musicSearchMode === "work" || !canSearch || shouldSuppressSearch || candidateSearchKey !== searchKey) return;
    const controller = new AbortController();
    const pending = candidates.filter(candidate => candidate.provider === "musicbrainz" &&
      !candidate.coverUrl);
    for (const candidate of pending) {
      void fetch("/api/cover-candidates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          title: candidate.title,
          originalTitle: candidate.originalTitle,
          mediaType: candidate.mediaType,
          releaseYear: candidate.releaseYear,
          titleSource: { provider: candidate.provider, externalId: candidate.externalId },
        }),
      }).then(async response => {
        if (!response.ok) return;
        const data = await response.json() as {
          candidates?: Array<{ imageUrl: string }>;
        };
        if (controller.signal.aborted) return;
        const first = data.candidates?.[0];
        setPhotos(previous => ({
          ...previous,
          [candidate.externalId]: first ? { url: first.imageUrl } : null,
        }));
      }).catch(() => {});
    }
    return () => controller.abort();
  }, [canSearch, shouldSuppressSearch, candidateSearchKey, searchKey, candidates, musicSearchMode]);

  useEffect(() => {
    if (!canSearch || shouldSuppressSearch) {
      return;
    }

    let isActive = true;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      setStatus("loading");
      setSearchError(null);

      void fetch("/api/media-title-candidates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(searchInput),
        signal: controller.signal,
      })
        .then(async (response) => {
          const data = (await response.json().catch(() => ({}))) as MediaTitleCandidatesResponse;

          if (!isActive) {
            return;
          }

          if (isCoverRequestError(data.error)) {
            setCandidates([]);
            setCandidateSearchKey(searchKey);
            setSearchError({ code: data.error, searchKey });
            setStatus("unavailable");
            return;
          }

          if (!response.ok) {
            setCandidates([]);
            setCandidateSearchKey("");
            setStatus("error");
            return;
          }

          const nextCandidates = data.candidates ?? [];

          setCandidates(nextCandidates);
          setCandidateSearchKey(searchKey);
          setStatus(nextCandidates.length > 0 ? "idle" : "empty");
        })
        .catch((error: unknown) => {
          if (!isActive || (error instanceof DOMException && error.name === "AbortError")) {
            return;
          }

          setCandidates([]);
          setCandidateSearchKey("");
          setStatus("error");
        });
    }, TITLE_SEARCH_DELAY_MS);

    return () => {
      isActive = false;
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [canSearch, searchInput, searchKey, shouldSuppressSearch]);

  if (!canSearch) {
    return null;
  }

  return (
    <div className="relative min-w-0 max-w-full">
      <ArchiveToasts
        key={`title-search-toasts-${searchKey}-${canSearch}-${shouldSuppressSearch}`}
        messages={visibleSearchError ? [{
          id: `title-search-${visibleSearchError.code}-${searchKey}`,
          tone: "error",
          text: COVER_REQUEST_ERROR_MESSAGES[visibleSearchError.code],
        } satisfies ArchiveToast] : []}
      />
      {visibleCandidates.length > 0 ? (
        <div className="mt-2 overflow-hidden rounded-md border border-stone-200 bg-white shadow-lg">
          {visibleCandidates.some((candidate) => candidate.provider === "bgg") ? (
            <div className="border-b border-stone-200 px-3 py-2"><BggAttribution /></div>
          ) : null}
          {hasVisibleGoogleBooksCandidates ? (
            <div className="border-b border-stone-200 px-3 py-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="https://books.google.com/googlebooks/images/poweredby.png"
                alt="Powered by Google"
                className="h-auto w-[62px]"
              />
            </div>
          ) : null}
          <div className="max-h-72 overflow-y-auto p-1">
            {visibleCandidates.map((candidate) => (
              <div
                key={`${candidate.provider}:${candidate.id}`}
                className="rounded-sm hover:bg-stone-100 focus-within:bg-stone-100"
              >
                <button
                  type="button"
                  className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-3 p-2 pb-1 text-left focus-visible:outline-none"
                  onClick={() => {
                    setSearchError(null);
                    setSuppressedSearchKey(
                      JSON.stringify({
                        mediaType,
                        query: musicSearchMode ? query.trim() : candidate.title.trim(),
                        musicSearchMode,
                      }),
                    );
                    setCandidates([]);
                    setCandidateSearchKey("");
                    setStatus("idle");
                    onSelect(candidate);
                  }}
                >
                  <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded bg-stone-100 text-xs font-medium uppercase text-stone-400">
                    {(candidate.coverUrl || (candidate.provider === "musicbrainz" && photos[candidate.externalId]?.url)) ? (
                      <ImageWithFallback
                        src={candidate.coverUrl || photos[candidate.externalId]!.url}
                        alt=""
                        className="h-full w-full object-cover"
                        fallback={candidate.provider.slice(0, 2)}
                      />
                    ) : (
                      candidate.provider.slice(0, 2)
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-stone-950">
                      {candidate.title}
                    </span>
                    {candidate.originalTitle ? (
                      <span className="block truncate text-xs text-stone-500">
                        {candidate.originalTitle}
                      </span>
                    ) : null}
                    <span className="mt-1 block text-xs text-stone-500">
                      {getCandidateMeta(candidate)}
                    </span>
                    {candidate.mediaType === "game" ? (
                      <span className="mt-1 block whitespace-normal break-words text-xs text-stone-600">
                        {candidate.platforms?.length
                          ? candidate.platforms.join(" · ")
                          : "Платформы не указаны"}
                      </span>
                    ) : null}
                  </span>
                </button>
                {candidate.provider === "google-books" ? (
                  <a
                    href={candidate.sourcePageUrl ?? `https://books.google.com/books?id=${encodeURIComponent(candidate.externalId)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mb-2 ml-[4.25rem] inline-flex text-xs font-medium text-blue-700 underline underline-offset-2 hover:text-blue-950"
                  >
                    Открыть в Google Books
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {isSearching ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-2 overflow-hidden rounded-md border border-amber-300 bg-amber-50 text-amber-950 shadow-sm"
        >
          <div className="flex items-center gap-2 px-3 py-2">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-amber-500 text-white shadow-[0_0_18px_rgba(245,158,11,0.45)]">
              <Search className="size-4 animate-pulse" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">
                Ищем записи
              </span>
              <span className="block truncate text-xs text-amber-800">
                Проверяем провайдеров по названию
              </span>
            </span>
          </div>
          <div className="h-1.5 max-w-full overflow-hidden bg-amber-200 [contain:paint]">
            <div className="title-search-progress h-full w-2/5 rounded-r-full bg-amber-600 shadow-[0_0_14px_rgba(217,119,6,0.65)]" />
          </div>
        </div>
      ) : (
        <p
          className={cn(
            "mt-2 text-xs text-stone-500",
            status === "idle" && "sr-only",
          )}
        >
          {status === "empty" ? (mediaType === "boardgame"
            ? "Подходящие записи не найдены. Попробуйте оригинальное название, bgg:<ID> или ссылку BoardGameGeek."
            : "Подходящие записи не найдены.") : null}
          {status === "error" ? "Не удалось получить варианты записи." : null}
        </p>
      )}
    </div>
  );
}
