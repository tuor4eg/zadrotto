"use client";

import { CoverAttribution } from "@/components/ui/cover-attribution";
import { BggAttribution } from "@/components/ui/bgg-attribution";
import { RefreshCw, Trash2, Upload } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { BookOpen, Calendar, Clapperboard, Code2, Dices, Gamepad2, Link2, Tv, type LucideIcon } from "lucide-react";

import { CoverPreview } from "@/app/author/(protected)/media/cover-preview";
import { MediaItemTile, type MediaItemTileItem } from "@/app/media-item-tile";
import { CarouselArrowButton } from "@/components/archive/carousel-arrow-button";
import { ARCHIVE_LIST_TARGET_TILE_WIDTH } from "@/lib/archive/tile-grid-capacity";
import { ArchiveToasts, type ArchiveToast } from "@/components/ui/archive-toasts";
import { ArchiveTooltip } from "@/components/ui/archive-tooltip";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/common/utils";
import { COVER_IMAGE_TYPES, DEFAULT_COVER_MAX_BYTES } from "@/lib/covers/config";
import { COVER_PROVIDER_LABELS } from "@/lib/covers/provider-settings";
import { resolveMediaItemDisplayTitles } from "@/lib/media/display-titles";
import {
  COVER_REQUEST_ERROR_MESSAGES,
  isCoverRequestError,
  type CoverRequestError,
} from "@/lib/covers/provider-errors";
import type { MediaTitleCandidate, SignedCoverCandidate } from "@/lib/covers/types";

const EMPTY_FILE_LABEL = "Файл не выбран";
const CURRENT_FILE_LABEL = "Текущая обложка";
const AUTO_COVER_SEARCH_DELAY_MS = 700;
const COVER_SWIPE_THRESHOLD_PX = 40;

function coverCandidateKey(candidate: Pick<SignedCoverCandidate, "provider" | "id">) {
  return `${candidate.provider}:${candidate.id}`;
}

type CoverPickerValues = {
  title: string;
  originalTitle: string;
  description?: string;
  mediaType: string;
  mediaTypeLabel?: string;
  releaseYear: string;
  titleSource?: Pick<MediaTitleCandidate, "provider" | "externalId"> | null;
};

type CoverSearchValues = Pick<CoverPickerValues, "title" | "originalTitle" | "mediaType" | "releaseYear" | "titleSource">;

type CoverPickerProps = {
  canSearchCandidates?: boolean;
  inputId: string;
  initialPreviewUrl?: string | null;
  initialImageType?: import("@/lib/covers/types").CoverImageType;
  maxFileBytes?: number;
  onArchiveTileChange?: (ready: boolean) => void;
  onFileRejected?: (error: "cover-too-large" | "cover-type") => void;
  presentation?: "candidates" | "archive-tile";
  releaseCandidates?: SignedCoverCandidate[];
  values: CoverPickerValues;
  thumbnailClassName?: string;
};

type CoverCandidatesResponse = {
  candidates?: SignedCoverCandidate[];
  error?:
    | "author-rate-limit"
    | "provider-daily-limit"
    | "provider-rate-limit"
    | "provider-unavailable"
    | "rate-limit-unavailable";
};

function hasCoverSearchInput(values: CoverSearchValues) {
  return Boolean((values.originalTitle || values.title).trim() && values.mediaType.trim());
}

function parseCoverReleaseYear(value: string) {
  const year = Number(value);
  return Number.isInteger(year) && year > 0 ? year : null;
}

const MEDIA_TYPE_ICONS: Record<string, LucideIcon> = {
  anime: Tv,
  boardgame: Dices,
  book: BookOpen,
  comic: BookOpen,
  film: Clapperboard,
  game: Gamepad2,
  manga: BookOpen,
  roblox: Code2,
  series: Tv,
};

function CoverSelectionDetails({
  description,
  mediaType,
  mediaTypeLabel,
  originalTitle,
  provider,
  releaseYear,
  title,
}: {
  description?: string;
  mediaType: string;
  mediaTypeLabel?: string;
  originalTitle: string;
  provider?: string | null;
  releaseYear: string;
  title: string;
}) {
  const { displayTitle, displayOriginalTitle } = resolveMediaItemDisplayTitles({
    title,
    originalTitle,
  });
  const year = parseCoverReleaseYear(releaseYear);
  const providerLabel = provider && provider in COVER_PROVIDER_LABELS
    ? COVER_PROVIDER_LABELS[provider as keyof typeof COVER_PROVIDER_LABELS]
    : null;
  const summary = description?.trim() ?? "";
  const MediaTypeIcon = MEDIA_TYPE_ICONS[mediaType] ?? Clapperboard;
  const facts = [
    mediaTypeLabel
      ? { key: "type", icon: MediaTypeIcon, label: "Тип", value: mediaTypeLabel.toLocaleLowerCase("ru") }
      : null,
    year ? { key: "year", icon: Calendar, label: "Год", value: String(year) } : null,
    providerLabel ? { key: "provider", icon: Link2, label: "Источник", value: providerLabel } : null,
  ].filter((fact) => fact !== null);

  if (!displayTitle) return null;

  return (
    <div className="media-carrier-font-pc-steam min-w-0 flex-1">
      <h3 className="text-2xl font-bold leading-tight text-stone-950">{displayTitle}</h3>
      {displayOriginalTitle ? (
        <p className="mt-1 text-sm text-stone-500">{displayOriginalTitle}</p>
      ) : null}
      {facts.length > 0 ? (
        <div className="mt-2 text-xs leading-5 text-stone-800">
          {facts.map((fact, index) => (
            <Fragment key={fact.key}>
              {index > 0 ? <span className="mx-1.5" aria-hidden="true">•</span> : null}
              <span title={fact.label} className="break-words">
                <fact.icon aria-hidden="true" className="mr-1 inline-block size-3.5 align-text-bottom text-stone-500" />
                <span className="sr-only">{fact.label}: </span>
                {fact.value}
              </span>
            </Fragment>
          ))}
        </div>
      ) : null}
      {summary ? (
        <p className="mt-3 line-clamp-5 text-sm leading-6 text-stone-600">{summary}</p>
      ) : null}
    </div>
  );
}

function getArchiveTileItem(
  values: CoverPickerValues,
  coverUrl: string | null,
  fallbackTitle: string,
  imageType: import("@/lib/covers/types").CoverImageType,
): MediaItemTileItem {
  return {
    id: 0,
    code: "preview",
    title: values.title.trim() || fallbackTitle,
    originalTitle: values.originalTitle.trim() || null,
    coverUrl,
    coverThumbUrl: coverUrl,
    coverImageType: imageType,
    mediaType: values.mediaType,
    releaseYear: parseCoverReleaseYear(values.releaseYear),
    averageScore: null,
    ratingsCount: 0,
  };
}

export function CoverPicker({
  canSearchCandidates = true,
  inputId,
  initialPreviewUrl,
  initialImageType = "cover",
  maxFileBytes = DEFAULT_COVER_MAX_BYTES,
  onArchiveTileChange,
  onFileRejected,
  presentation = "candidates",
  releaseCandidates,
  values,
  thumbnailClassName = "h-28 w-20 rounded object-cover",
}: CoverPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState(
    initialPreviewUrl ? CURRENT_FILE_LABEL : EMPTY_FILE_LABEL,
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(initialPreviewUrl ?? null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [isCoverRemoved, setIsCoverRemoved] = useState(false);
  const [selectedCandidateToken, setSelectedCandidateToken] = useState("");
  const [selectedCandidateKey, setSelectedCandidateKey] = useState("");
  const coverPointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const [candidates, setCandidates] = useState<SignedCoverCandidate[]>([]);
  const [candidatesSearchKey, setCandidatesSearchKey] = useState("");
  const [searchError, setSearchError] = useState<{
    code: CoverRequestError;
    searchKey: string;
  } | null>(null);
  const [searchStatus, setSearchStatus] = useState<
    "idle" | "loading" | "empty" | "error" | "limited" | "unavailable"
  >("idle");
  const [isPending, startTransition] = useTransition();
  const coverSearchValues = useMemo(
    () => ({
      title: values.title,
      originalTitle: values.originalTitle,
      mediaType: values.mediaType,
      releaseYear: values.releaseYear,
      titleSource: values.titleSource ?? null,
    }),
    [values.mediaType, values.originalTitle, values.releaseYear, values.title, values.titleSource],
  );
  const coverSearchKey = useMemo(
    () => JSON.stringify(coverSearchValues),
    [coverSearchValues],
  );
  const hasSearchInput = hasCoverSearchInput(coverSearchValues);
  const shouldSearch = canSearchCandidates && !previewUrl && hasSearchInput;
  const visibleSearchError =
    shouldSearch && searchError?.searchKey === coverSearchKey ? searchError : null;
  const isSearching = searchStatus === "loading" || isPending;
  const visibleCandidates = releaseCandidates ??
    (canSearchCandidates && hasSearchInput && candidatesSearchKey === coverSearchKey
      ? candidates
      : []);
  const hasVisibleGoogleBooksCandidates = visibleCandidates.some(
    (candidate) => candidate.provider === "google-books",
  );
  const previewCandidate = visibleCandidates.find((candidate) => coverCandidateKey(candidate) === selectedCandidateKey)
    ?? visibleCandidates[0]
    ?? null;
  const submittedCandidateToken = presentation === "archive-tile" && !previewUrl
    ? previewCandidate?.token ?? ""
    : selectedCandidateToken ||
      (!previewUrl && !isCoverRemoved ? visibleCandidates[0]?.token ?? "" : "");
  const previewCandidateIndex = previewCandidate
    ? visibleCandidates.findIndex((candidate) => coverCandidateKey(candidate) === coverCandidateKey(previewCandidate))
    : -1;
  const customCoverUrl = presentation === "archive-tile" ? previewUrl : null;
  const archiveCoverUrl = customCoverUrl ?? previewCandidate?.imageUrl ?? null;
  const canBrowseCovers = presentation === "archive-tile" && !customCoverUrl && visibleCandidates.length > 1 && previewCandidateIndex >= 0;
  const archiveTileItem = presentation === "archive-tile" && (archiveCoverUrl || values.titleSource || releaseCandidates)
    ? getArchiveTileItem(values, archiveCoverUrl, previewCandidate?.title ?? values.title,
      customCoverUrl ? (localPreviewUrl ? "cover" : initialImageType) : previewCandidate?.imageType ?? "cover")
    : null;
  const isSupportedFileType = (file: File) =>
    COVER_IMAGE_TYPES.some((type) => type === file.type);

  const archivePreviewSettled = Boolean(archiveTileItem)
    || searchStatus === "empty"
    || searchStatus === "error"
    || searchStatus === "unavailable";

  useEffect(() => {
    if (presentation !== "archive-tile") return;
    onArchiveTileChange?.(archivePreviewSettled);
  }, [archivePreviewSettled, onArchiveTileChange, presentation]);

  function showCoverAt(index: number) {
    const candidate = visibleCandidates[index];
    if (!candidate) return;
    setSelectedCandidateKey(coverCandidateKey(candidate));
    setIsCoverRemoved(false);
  }

  function clearCoverPointer(event: { currentTarget: HTMLElement; pointerId: number }) {
    coverPointerStartRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  useEffect(() => {
    return () => {
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  const fetchCandidates = async () => {
    const response = await fetch("/api/cover-candidates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(coverSearchValues),
    });

    const data = (await response.json()) as CoverCandidatesResponse;

    if (isCoverRequestError(data.error)) {
      return { candidates: [], error: data.error };
    }

    if (!response.ok) {
      return null;
    }

    return { candidates: data.candidates ?? [], error: null };
  };

  const searchCandidates = () => {
    if (!canSearchCandidates || !hasSearchInput) {
      setCandidates([]);
      setSearchError(null);
      setSearchStatus("idle");
      return;
    }

    startTransition(async () => {
      setSearchStatus("loading");
      setSearchError(null);

      try {
        const result = await fetchCandidates();

        if (!result) {
          setCandidates([]);
          setSearchStatus("error");
          return;
        }

        setCandidates(result.candidates);
        setCandidatesSearchKey(coverSearchKey);
        setSearchError(result.error ? { code: result.error, searchKey: coverSearchKey } : null);
        setSearchStatus(result.error ? "unavailable" : result.candidates.length > 0 ? "idle" : "empty");
      } catch {
        setCandidates([]);
        setCandidatesSearchKey("");
        setSearchStatus("error");
      }
    });
  };

  useEffect(() => {
    if (shouldSearch) {
      let isActive = true;
      const timeoutId = window.setTimeout(() => {
        setSearchStatus("loading");

        void fetchCandidates()
          .then((result) => {
            if (!isActive || !result) {
              return;
            }

            setCandidates(result.candidates);
            setCandidatesSearchKey(coverSearchKey);
            setSearchError(result.error ? { code: result.error, searchKey: coverSearchKey } : null);
            setSearchStatus(result.error ? "unavailable" : result.candidates.length > 0 ? "idle" : "empty");
          })
          .catch(() => {
            if (isActive) {
              setCandidates([]);
              setCandidatesSearchKey("");
              setSearchStatus("error");
            }
          });
      }, AUTO_COVER_SEARCH_DELAY_MS);

      return () => {
        isActive = false;
        window.clearTimeout(timeoutId);
      };
    }

    // searchCandidates intentionally captures the latest form values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverSearchKey, shouldSearch]);

  return (
    <>
      <ArchiveToasts
        key={`cover-search-toasts-${coverSearchKey}-${shouldSearch}`}
        messages={visibleSearchError ? [{
          id: `cover-search-${visibleSearchError.code}-${coverSearchKey}`,
          tone: "error",
          text: COVER_REQUEST_ERROR_MESSAGES[visibleSearchError.code],
        } satisfies ArchiveToast] : []}
      />
      <input
        type="hidden"
        name="coverAction"
        value={isCoverRemoved && !submittedCandidateToken ? "remove" : "keep"}
      />
      <input type="hidden" name="coverCandidateToken" value={submittedCandidateToken} />

      <div className={presentation === "archive-tile" && !previewUrl ? "contents" : "flex flex-wrap items-center gap-3"}>
        <input
          ref={inputRef}
          id={inputId}
          name="coverFile"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;

            if (file && !isSupportedFileType(file)) {
              event.currentTarget.value = "";
              onFileRejected?.("cover-type");
              return;
            }

            if (file && file.size > maxFileBytes) {
              event.currentTarget.value = "";
              onFileRejected?.("cover-too-large");
              return;
            }

            const nextPreviewUrl = file ? URL.createObjectURL(file) : null;

            setIsCoverRemoved(false);
            setSelectedCandidateToken("");
            setFileName(file?.name ?? (initialPreviewUrl ? CURRENT_FILE_LABEL : EMPTY_FILE_LABEL));
            setLocalPreviewUrl(nextPreviewUrl);
            setPreviewUrl(nextPreviewUrl ?? initialPreviewUrl ?? null);
          }}
        />
        {presentation === "archive-tile" ? (
          !archiveTileItem ? (
            <ArchiveTooltip label="Выбрать файл" portal side="top" className="w-fit justify-self-start">
              <label
                htmlFor={inputId}
                aria-label="Выбрать файл"
                className={cn(
                  buttonVariants({ variant: "outline", size: "icon" }),
                  "size-8 cursor-pointer bg-white/80 opacity-75 hover:opacity-100",
                )}
              >
                <Upload aria-hidden="true" />
              </label>
            </ArchiveTooltip>
          ) : null
        ) : (
          <label
            htmlFor={inputId}
            className={cn(buttonVariants({ size: "sm" }), "cursor-pointer")}
          >
            Выбрать файл
          </label>
        )}
        {previewUrl ? (
          <ArchiveTooltip label={presentation === "archive-tile" ? "Удалить обложку" : ""} portal={presentation === "archive-tile"} side="top">
            <Button
              type="button"
              variant="outline"
              size={presentation === "archive-tile" ? "icon" : "sm"}
              className={presentation === "archive-tile" ? "size-10" : undefined}
              aria-label="Удалить обложку"
              onClick={() => {
                if (inputRef.current) {
                  inputRef.current.value = "";
                }

                setIsCoverRemoved(true);
                setSelectedCandidateToken("");
                setFileName(EMPTY_FILE_LABEL);
                setLocalPreviewUrl(null);
                setPreviewUrl(null);
              }}
            >
              {presentation === "archive-tile" ? <Trash2 aria-hidden="true" /> : "Удалить обложку"}
            </Button>
          </ArchiveTooltip>
        ) : null}
        {!previewUrl && presentation !== "archive-tile" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={searchCandidates}
            disabled={!canSearchCandidates || !hasSearchInput || isSearching}
            aria-label={isSearching ? "Идет поиск" : "Обновить"}
            title={isSearching ? "Идет поиск..." : "Обновить варианты"}
          >
            <RefreshCw className={cn("size-4", isSearching ? "animate-spin" : "")} />
            {isSearching ? "Идет поиск..." : "Обновить варианты"}
          </Button>
        ) : null}
        {presentation === "archive-tile" ? null : (
          <span className="min-w-0 truncate text-sm text-stone-500">{fileName}</span>
        )}
      </div>

      {archiveTileItem ? (
        <div className="grid justify-items-start gap-3">
          {!customCoverUrl && previewCandidate?.provider === "bgg" ? <BggAttribution /> : null}
          {!customCoverUrl && previewCandidate?.provider === "google-books" ? (
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="https://books.google.com/googlebooks/images/poweredby.png"
                alt="Powered by Google"
                className="h-auto w-[62px]"
              />
            </div>
          ) : null}
          <div className="flex w-full items-start gap-2">
          <div
            className={`relative shrink-0${canBrowseCovers ? " touch-pan-y" : ""}`}
            style={{ width: ARCHIVE_LIST_TARGET_TILE_WIDTH }}
            onPointerDown={canBrowseCovers ? (event) => {
              if (event.pointerType === "mouse") return;
              event.currentTarget.setPointerCapture(event.pointerId);
              coverPointerStartRef.current = { x: event.clientX, y: event.clientY };
            } : undefined}
            onPointerUp={canBrowseCovers ? (event) => {
              const start = coverPointerStartRef.current;
              clearCoverPointer(event);
              if (!start || event.pointerType === "mouse") return;
              const dx = event.clientX - start.x;
              const dy = event.clientY - start.y;
              if (Math.abs(dx) < COVER_SWIPE_THRESHOLD_PX || Math.abs(dx) <= Math.abs(dy)) return;
              showCoverAt(previewCandidateIndex + (dx < 0 ? 1 : -1));
            } : undefined}
            onPointerCancel={canBrowseCovers ? clearCoverPointer : undefined}
          >
            <MediaItemTile
              hoverEffect={false}
              interactive={false}
              item={archiveTileItem}
              ratingDisplay="none"
            />
            {canBrowseCovers && previewCandidateIndex > 0 ? (
              <CarouselArrowButton
                direction="previous"
                aria-label="Предыдущая обложка"
                className="absolute left-1 top-1/2 z-10 hidden -translate-y-1/2 md:grid"
                onClick={() => showCoverAt(previewCandidateIndex - 1)}
              />
            ) : null}
            {canBrowseCovers && previewCandidateIndex < visibleCandidates.length - 1 ? (
              <CarouselArrowButton
                direction="next"
                aria-label="Следующая обложка"
                className="absolute right-1 top-1/2 z-10 hidden -translate-y-1/2 md:grid"
                onClick={() => showCoverAt(previewCandidateIndex + 1)}
              />
            ) : null}
            <div className="absolute right-2 top-2 z-20 flex gap-1">
              <ArchiveTooltip label="Выбрать файл" portal side="top">
                <label
                  htmlFor={inputId}
                  aria-label="Выбрать файл"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "icon" }),
                    "size-8 cursor-pointer bg-white/80 opacity-75 hover:opacity-100",
                  )}
                >
                  <Upload aria-hidden="true" />
                </label>
              </ArchiveTooltip>
              {!previewUrl ? (
                <ArchiveTooltip label={isSearching ? "Идет поиск" : "Обновить"} portal side="top">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-8 bg-white/80 opacity-75 hover:opacity-100"
                    onClick={searchCandidates}
                    disabled={!canSearchCandidates || !hasSearchInput || isSearching}
                    aria-label={isSearching ? "Идет поиск" : "Обновить"}
                  >
                    <RefreshCw className={cn("size-4", isSearching ? "animate-spin" : "")} />
                  </Button>
                </ArchiveTooltip>
              ) : null}
            </div>
          </div>
          <CoverSelectionDetails
            description={values.description}
            mediaType={values.mediaType}
            mediaTypeLabel={values.mediaTypeLabel}
            originalTitle={values.originalTitle}
            provider={values.titleSource?.provider ?? previewCandidate?.provider}
            releaseYear={values.releaseYear}
            title={archiveTileItem.title}
          />
          </div>
          {!customCoverUrl ? <CoverAttribution attribution={previewCandidate?.attribution} sourceOnly /> : null}
          {!archiveCoverUrl && searchStatus === "empty" ? (
            <p className="text-xs text-stone-500">
              Обложки не найдены. Можно загрузить обложку вручную.
            </p>
          ) : null}
          {!customCoverUrl && previewCandidate?.provider === "google-books" ? (
            <a
              href={previewCandidate.sourcePageUrl ?? `https://books.google.com/books?id=${encodeURIComponent(previewCandidate.id.replace(/^volume:/, ""))}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex text-xs font-medium text-blue-700 underline underline-offset-2 hover:text-blue-950"
            >
              Google Books
            </a>
          ) : null}
        </div>
      ) : null}

      {previewUrl && !archiveTileItem ? (
        <CoverPreview
          src={previewUrl}
          alt="Обложка"
          buttonClassName="mt-3 block w-fit rounded-md border border-stone-200 bg-white p-1 text-left transition-colors hover:border-stone-400"
          thumbnailClassName={thumbnailClassName}
        />
      ) : null}

      {!previewUrl && !archiveTileItem ? (
        <div className="mt-3 grid gap-3">
          {presentation === "candidates" && visibleCandidates.length > 0 ? (
            <div className="grid gap-3">
              {visibleCandidates.some((candidate) => candidate.provider === "bgg") ? <BggAttribution /> : null}
              {hasVisibleGoogleBooksCandidates ? (
                <div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="https://books.google.com/googlebooks/images/poweredby.png"
                    alt="Powered by Google"
                    className="h-auto w-[62px]"
                  />
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {visibleCandidates.map((candidate) => {
                  const isSelected = selectedCandidateToken === candidate.token;

                  return (
                    <div
                      key={`${candidate.provider}:${candidate.id}`}
                      className={cn(
                        "rounded-md border bg-white p-2 transition-colors",
                        isSelected ? "border-stone-950" : "border-stone-200",
                      )}
                    >
                      <CoverPreview
                        src={candidate.imageUrl}
                        alt={candidate.title}
                        buttonClassName="block w-full overflow-hidden rounded bg-stone-100 text-left transition-opacity hover:opacity-90"
                        thumbnailClassName="aspect-square w-full object-cover"
                      />
                      <span className="mt-2 block truncate text-xs font-medium text-stone-900">
                        {candidate.title}
                      </span>
                      <span className="block text-xs text-stone-500">
                        {candidate.year ? `${candidate.provider}, ${candidate.year}` : candidate.provider}
                      </span>
                      <CoverAttribution attribution={candidate.attribution} sourceOnly />
                      {candidate.provider === "google-books" ? (
                        <a
                          href={candidate.sourcePageUrl ?? `https://books.google.com/books?id=${encodeURIComponent(candidate.id.replace(/^volume:/, ""))}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex text-xs font-medium text-blue-700 underline underline-offset-2 hover:text-blue-950"
                        >
                          Google Books
                        </a>
                      ) : null}
                      <Button
                        type="button"
                        variant={isSelected ? "default" : "outline"}
                        size="sm"
                        className="mt-2 w-full"
                        onClick={() => {
                          setSearchError(null);
                          setSelectedCandidateToken(candidate.token);
                          setIsCoverRemoved(false);
                          setFileName(`Вариант: ${candidate.title}`);
                          setPreviewUrl(candidate.imageUrl);
                        }}
                      >
                        {isSelected ? "Выбрано" : "Выбрать"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
          {searchStatus === "loading" ? (
            <p className="text-xs text-stone-500">Ищу варианты обложки...</p>
          ) : null}
          {searchStatus === "empty" ? (
            <p className="text-xs text-stone-500">
              Обложки не найдены. Можно загрузить обложку вручную.
            </p>
          ) : null}
          {searchStatus === "error" ? (
            <p className="text-xs text-stone-500">
              Не удалось получить обложки. Можно загрузить обложку вручную.
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
