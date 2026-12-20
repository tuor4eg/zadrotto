"use client";

import { RefreshCw, Save, Search, Sparkles } from "lucide-react";
import { startTransition, useCallback, useMemo, useRef, useState } from "react";

import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { Button } from "@/components/ui/button";
import { CoverPicker } from "@/components/ui/cover-picker";
import { appendGenreSeriesSuggestions } from "@/lib/media/genre-series-suggestions";
import { FranchiseSuggestionStatus } from "@/components/ui/franchise-suggestion-status";
import { SearchInput } from "@/components/ui/search-input";
import { Input, Label, Select } from "@/components/ui/form";
import {
  MediaMetadataFacts,
  type MediaMetadataFactsValue,
} from "@/components/ui/media-metadata-facts";
import type { SignedCoverCandidate } from "@/lib/covers/types";
import { MusicBrainzWorkPicker } from "@/components/ui/musicbrainz-work-picker";
import { getMusicBrainzWorkErrorMessage } from "@/lib/media/musicbrainz-work-errors";
import { MediaTitleCandidatePicker } from "@/components/ui/media-title-candidate-picker";
import {
  MediaTitleAliasAddButton,
  MediaTitleAliasFields,
} from "@/components/ui/media-title-alias-fields";
import { SearchableFranchiseMultiSelect } from "@/components/ui/searchable-franchise-multi-select";
import { Tooltip } from "@/components/ui/tooltip";
import { ImageUploadForm, runServerActionWithImageUploadGuard } from "@/components/forms/image-upload-form";
import { MediaItemDuplicateCheck } from "@/components/media-item-duplicate-check";
import type { getAuthorOptions } from "@/db/queries/authors";
import type { getAdminFranchiseOptions } from "@/db/queries/franchises";
import type { getMediaCarrierOptions } from "@/db/queries/media-carriers";
import type { getMediaTypeOptions } from "@/db/queries/media-types";
import type { MediaTitleCandidate, MediaTitleMetadata, SignedMediaTitleCandidate } from "@/lib/covers/types";
import {
  COVER_REQUEST_ERROR_MESSAGES,
  getAggregatedProviderRequestError,
  isCoverRequestError,
  type CoverRequestError,
  type ProviderRequestError,
} from "@/lib/covers/provider-errors";
import { getMediaMetadataRefreshSource } from "@/lib/media/metadata-refresh-source";
import { hasMediaItemDuplicateIdentityChanged } from "@/lib/media/media-item-duplicate-identity";
import { rankMetadataRefreshCandidates } from "@/lib/media/rank-metadata-refresh-candidates";
import {
  getMediaTitleCandidateFormFields,
  getMediaTitleMetadataFormFields,
  mergeMediaTitleMetadataAliases,
} from "@/lib/media/title-candidate-form";
import { getMediaTypeLabel, type MediaType } from "@/lib/media/types";
import {
  appendUniqueFranchiseIds,
  requestFranchiseSuggestions,
  resolveSuggestedFranchises,
} from "@/lib/ai/scenarios/suggest-franchises-client";
import { AdminToasts, type AdminToast } from "../admin-toasts";
import { InlineFranchiseDialog } from "./inline-franchise-dialog";
import { getAdminMediaErrorMessage } from "./messages";

type MediaFormValues = {
  id?: number;
  title?: string;
  originalTitle?: string | null;
  aliases?: string[];
  description?: string | null;
  mediaType?: MediaType;
  franchiseIds?: number[];
  mediaCarrierId?: number | null;
  releaseYear?: number | null;
  coverUrl?: string | null;
  coverImageType?: import("@/lib/covers/types").CoverImageType;
  coverSourceProvider?: string | null;
  coverSourceExternalId?: string | null;
  coverSourcePageUrl?: string | null;
  createdByAuthorId?: number | null;
};

type AdminMediaFormProps = {
  action: (formData: FormData) => Promise<void | { error: string; existingCode?: string }>;
  submitLabel: string;
  authors: Awaited<ReturnType<typeof getAuthorOptions>>;
  franchises: Awaited<ReturnType<typeof getAdminFranchiseOptions>>;
  mediaCarriers: Awaited<ReturnType<typeof getMediaCarrierOptions>>;
  mediaTypes: Awaited<ReturnType<typeof getMediaTypeOptions>>;
  requireAuthor?: boolean;
  values?: MediaFormValues;
  metadata?: MediaMetadataFactsValue | null;
  errorMessage?: string | null;
  successMessage?: string | null;
  maxTitleAliases: number;
  canSuggestFranchises?: boolean;
};

type MediaTitleMetadataResponse = {
  error?: unknown;
  metadata?: (MediaMetadataFactsValue & {
    fields?: MediaTitleMetadata["fields"];
    metadataCandidateToken?: string | null;
    titleSourceToken?: string;
  }) | null;
};

type FetchedMediaTitleMetadata = NonNullable<MediaTitleMetadataResponse["metadata"]>;

type MediaTitleCandidatesResponse = {
  candidates?: SignedMediaTitleCandidate[];
  error?: unknown;
};

type MediaTitleMetadataRequest = Pick<MediaTitleCandidate, "externalId" | "mediaType" | "provider">;

async function fetchMediaTitleCandidates(input: { mediaType: MediaType; query: string }) {
  const response = await fetch("/api/media-title-candidates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  const data = (await response.json().catch(() => ({}))) as MediaTitleCandidatesResponse;

  return {
    candidates: response.ok ? data.candidates ?? [] : [],
    error: isCoverRequestError(data.error) ? data.error : null,
  };
}

async function fetchMediaTitleMetadata(
  candidate: MediaTitleMetadataRequest,
  options?: { enrichTitleFields?: boolean },
) {
  const response = await fetch("/api/media-title-metadata", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: candidate.provider,
      externalId: candidate.externalId,
      mediaType: candidate.mediaType,
      enrichTitleFields: options?.enrichTitleFields === true,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as MediaTitleMetadataResponse;

  return {
    error: isCoverRequestError(data.error) ? data.error : null,
    metadata: response.ok ? data.metadata ?? null : null,
  };
}

export function AdminMediaForm({
  action,
  submitLabel,
  authors,
  franchises,
  mediaCarriers,
  mediaTypes,
  requireAuthor = false,
  values,
  metadata = null,
  errorMessage,
  successMessage,
  maxTitleAliases,
  canSuggestFranchises = false,
}: AdminMediaFormProps) {
  const hasAuthors = authors.length > 0;
  const [selectedMediaType, setSelectedMediaType] = useState<MediaType>(
    values?.mediaType ?? mediaTypes[0]?.code ?? "",
  );
  const isEditing = Boolean(values?.id);
  const selectedMediaTypeLabel = selectedMediaType
    ? getMediaTypeLabel(selectedMediaType, mediaTypes)
    : "Тип не выбран";
  const [title, setTitle] = useState(values?.title ?? "");
  const [originalTitle, setOriginalTitle] = useState(values?.originalTitle ?? "");
  const [aliases, setAliases] = useState(values?.aliases ?? []);
  const [description, setDescription] = useState(values?.description ?? "");
  const [releaseYear, setReleaseYear] = useState(values?.releaseYear ? String(values.releaseYear) : "");
  const [canSearchCoverCandidates, setCanSearchCoverCandidates] = useState(isEditing);
  const [selectedMetadata, setSelectedMetadata] = useState<MediaMetadataFactsValue | null>(metadata);
  const [metadataCandidateToken, setMetadataCandidateToken] = useState("");
  const [selectedTitleSource, setSelectedTitleSource] = useState<
    Pick<MediaTitleCandidate, "provider" | "externalId"> & { token: string } | null
  >(() =>
    metadata?.sourceProvider && metadata.sourceExternalId
      ? {
          provider: metadata.sourceProvider as MediaTitleCandidate["provider"],
          externalId: metadata.sourceExternalId,
          token: "",
        }
      : null,
  );
  const [hasSelectedNewTitleSource, setHasSelectedNewTitleSource] = useState(false);
  const metadataRequestVersionRef = useRef(0);
  const [isTitleProviderSearchOpen, setIsTitleProviderSearchOpen] = useState(!isEditing);
  const existingWorkAnchor = metadata?.facts.musicBrainzWork === true ? metadata.sourceExternalId ?? undefined : undefined;
  const [musicSearchMode, setMusicSearchMode] = useState<"artist" | "work">(existingWorkAnchor ? "work" : "artist");
  const [workCoverCandidates, setWorkCoverCandidates] = useState<SignedCoverCandidate[]>([]);
  const [workSelected, setWorkSelected] = useState(Boolean(existingWorkAnchor));
  const searchingWorks = selectedMediaType === "music" && musicSearchMode === "work";
  const [workSearchQuery, setWorkSearchQuery] = useState<string | null>(null);
  const titleSearchValue = searchingWorks ? workSearchQuery ?? title : title;
  const hasWorkTitleField = searchingWorks && workSelected && !existingWorkAnchor;

  function updateTitle(nextTitle: string) {
    metadataRequestVersionRef.current += 1;
    setTitle(nextTitle);
    if (searchingWorks && !existingWorkAnchor && (workSearchQuery !== null || !nextTitle.trim())) {
      setWorkSearchQuery(null);
      setTitleProviderSearchKey(key => key + 1);
      setWorkSelected(false);
      setOriginalTitle("");
      setReleaseYear("");
      setWorkError(null);
    }
    if (!nextTitle.trim()) {
      if (!isEditing) setAliases([]);
    }
    setSelectedTitleSource(null);
    setHasSelectedNewTitleSource(true);
    setCanSearchCoverCandidates(isEditing);
    setSelectedMetadata(null);
    setMetadataCandidateToken("");
  }

  const [titleProviderSearchKey, setTitleProviderSearchKey] = useState(0);
  const [isRefreshingMetadata, setIsRefreshingMetadata] = useState(false);
  const [selectedMediaCarrierId, setSelectedMediaCarrierId] = useState(
    values?.mediaCarrierId ? String(values.mediaCarrierId) : "",
  );
  const [selectedFranchiseIds, setSelectedFranchiseIds] = useState(
    values?.franchiseIds?.map(String) ?? [],
  );
  const [franchiseOptions, setFranchiseOptions] = useState(franchises);
  const [franchiseSelectResetKey, setFranchiseSelectResetKey] = useState(0);
  const [isSuggestingFranchises, setIsSuggestingFranchises] = useState(false);
  const [localErrorToast, setLocalErrorToast] = useState<AdminToast | null>(null);
  const [isSavingWork, setIsSavingWork] = useState(false);
  const [workError, setWorkError] = useState<{ error: string; existingCode?: string } | null>(null);
  const [duplicateBlocked, setDuplicateBlocked] = useState(false);
  const shouldCheckDuplicates = !searchingWorks && (!isEditing || Boolean(selectedTitleSource?.token) || hasMediaItemDuplicateIdentityChanged({
    mediaType: values?.mediaType ?? selectedMediaType,
    title: values?.title ?? "",
    originalTitle: values?.originalTitle ?? null,
    aliases: values?.aliases ?? [],
    releaseYear: values?.releaseYear ?? null,
  }, {
    mediaType: selectedMediaType,
    title,
    originalTitle,
    aliases,
    releaseYear: releaseYear.trim() ? Number(releaseYear) : null,
  }));
  const availableMediaCarriers = useMemo(
    () => mediaCarriers.filter((carrier) => carrier.mediaTypes.includes(selectedMediaType)),
    [mediaCarriers, selectedMediaType],
  );
  const toastMessages = [
    ...(successMessage ? [{ id: "success", tone: "success" as const, text: successMessage }] : []),
    ...(errorMessage ? [{ id: "error", tone: "error" as const, text: errorMessage }] : []),
    ...(localErrorToast ? [localErrorToast] : []),
  ] satisfies AdminToast[];
  const metadataRefreshSource = getMediaMetadataRefreshSource({
    mediaType: selectedMediaType,
    titleSource: selectedTitleSource,
    metadata: selectedMetadata,
  });
  const canRefreshMetadata = !searchingWorks && (Boolean(metadataRefreshSource) || title.trim().length >= 2);
  const handleDuplicateBlockedChange = useCallback((blocked: boolean) => {
    setDuplicateBlocked(blocked);
  }, []);

  async function refreshMetadata() {
    if (!canRefreshMetadata || isRefreshingMetadata) {
      return;
    }

    const requestVersion = metadataRequestVersionRef.current + 1;
    metadataRequestVersionRef.current = requestVersion;
    setIsRefreshingMetadata(true);
    setLocalErrorToast(null);

    try {
      const titleCandidatesResult = metadataRefreshSource
        ? null
        : await fetchMediaTitleCandidates({
              mediaType: selectedMediaType,
              query: title,
            });

      if (titleCandidatesResult?.error) {
        if (metadataRequestVersionRef.current === requestVersion) {
          setLocalErrorToast(
            createProviderErrorToast("metadata-refresh", titleCandidatesResult.error),
          );
        }
        return;
      }

      const refreshSources = metadataRefreshSource
        ? [metadataRefreshSource]
        : rankMetadataRefreshCandidates(
            titleCandidatesResult?.candidates ?? [],
            { originalTitle, releaseYear, title },
          );

      if (refreshSources.length === 0) {
        if (metadataRequestVersionRef.current === requestVersion) {
          setLocalErrorToast({
            id: `metadata-refresh-${Date.now()}`,
            tone: "error",
            text: "Не удалось найти тайтл у провайдера.",
          });
        }
        return;
      }

      let nextMetadata: FetchedMediaTitleMetadata | null = null;
      const providerErrors: ProviderRequestError[] = [];
      let nextTitleSource: Pick<
        SignedMediaTitleCandidate,
        "provider" | "externalId" | "titleSourceToken"
      > | null = null;

      for (const refreshSource of refreshSources) {
        const metadataResult = await fetchMediaTitleMetadata({
          provider: refreshSource.provider,
          externalId: refreshSource.externalId,
          mediaType: refreshSource.mediaType,
        });
        nextMetadata = metadataResult.metadata;

        if (metadataResult.error) {
          if (metadataResult.error === "author-rate-limit") {
            if (metadataRequestVersionRef.current === requestVersion) {
              setLocalErrorToast(
                createProviderErrorToast("metadata-refresh", metadataResult.error),
              );
            }
            return;
          }
          providerErrors.push(metadataResult.error);
          continue;
        }

        if (nextMetadata) {
          if (
            "titleSourceToken" in refreshSource &&
            typeof refreshSource.titleSourceToken === "string"
          ) {
            nextTitleSource = {
              provider: refreshSource.provider,
              externalId: refreshSource.externalId,
              titleSourceToken: refreshSource.titleSourceToken,
            };
          }
          break;
        }
      }

      if (!nextMetadata) {
        if (metadataRequestVersionRef.current === requestVersion) {
          const providerError = getAggregatedProviderRequestError(providerErrors);
          setLocalErrorToast(
            providerError
              ? createProviderErrorToast("metadata-refresh", providerError)
              : {
                  id: `metadata-refresh-${Date.now()}`,
                  tone: "error",
                  text: "Не удалось обновить факты.",
                },
          );
        }
        return;
      }

      if (metadataRequestVersionRef.current === requestVersion) {
        setSelectedMetadata(nextMetadata);
        if (!isEditing && nextMetadata.suggestedFranchiseIds?.length) {
          setSelectedFranchiseIds((current) => appendGenreSeriesSuggestions(current, nextMetadata.suggestedFranchiseIds ?? [], franchiseOptions));
          setFranchiseSelectResetKey((current) => current + 1);
        }
        setMetadataCandidateToken(nextMetadata.metadataCandidateToken ?? "");
        if (nextTitleSource) {
          setSelectedTitleSource({
            provider: nextTitleSource.provider,
            externalId: nextTitleSource.externalId,
            token: nextTitleSource.titleSourceToken,
          });
          setHasSelectedNewTitleSource(true);
        }
      }
    } catch {
      if (metadataRequestVersionRef.current === requestVersion) {
        setLocalErrorToast(createProviderErrorToast("metadata-refresh", "provider-unavailable"));
      }
    } finally {
      setIsRefreshingMetadata(false);
    }
  }

  async function suggestFranchises() {
    if (!title.trim() || !selectedMediaType || isSuggestingFranchises) return;
    metadataRequestVersionRef.current += 1;
    setIsSuggestingFranchises(true);
    setLocalErrorToast(null);

    try {
      const franchiseIds = await requestFranchiseSuggestions({
        title,
        originalTitle,
        aliases,
        description,
        mediaType: selectedMediaType,
        mediaTypeLabel: selectedMediaTypeLabel,
        releaseYear: /^\d+$/.test(releaseYear) ? Number(releaseYear) : null,
        mediaCarrier: mediaCarriers.find(
          (carrier) => String(carrier.id) === selectedMediaCarrierId,
        )?.name ?? null,
        metadata: selectedMetadata?.facts ?? {},
        selectedFranchiseIds: selectedFranchiseIds.map(Number),
      });
      const suggested = resolveSuggestedFranchises(
        franchiseOptions,
        selectedFranchiseIds,
        franchiseIds,
      );

      if (suggested.length === 0) {
        setLocalErrorToast({
          id: `franchise-suggestions-empty-${Date.now()}`,
          tone: "success",
          text: "Подходящих серий не найдено.",
        });
        return;
      }
      setSelectedFranchiseIds((current) =>
        appendUniqueFranchiseIds(current, suggested.map((option) => option.id)));
      setFranchiseSelectResetKey((current) => current + 1);
      setLocalErrorToast({
        id: `franchise-suggestions-${Date.now()}`,
        tone: "success",
        text: `Добавлены серии: ${suggested.map((option) => option.title).join(", ")}.`,
      });
    } catch {
      setLocalErrorToast({
        id: `franchise-suggestions-error-${Date.now()}`,
        tone: "error",
        text: "Не удалось подобрать серии. Попробуйте ещё раз позже.",
      });
    } finally {
      setIsSuggestingFranchises(false);
    }
  }

  return (
    <ImageUploadForm
      action={async formData => { await action(formData); }}
      onSubmit={event => {
        if (!searchingWorks) return;
        event.preventDefault();
        if (isSavingWork || !workSelected) return;
        const formData = new FormData(event.currentTarget);
        setWorkError(null);
        setIsSavingWork(true);
        startTransition(async () => {
          try {
            await runServerActionWithImageUploadGuard(
              async () => { setWorkError(await action(formData) ?? null); },
              message => {
                setLocalErrorToast({ id: `cover-upload-rejected-${Date.now()}`, tone: "error", text: message });
              },
            );
          } finally {
            setIsSavingWork(false);
          }
        });
      }}
      className="grid gap-5"
      noValidate
      onUploadRejected={(message) => {
        setLocalErrorToast({
          id: `cover-upload-rejected-${Date.now()}`,
          tone: "error",
          text: message,
        });
      }}
    >
      <AdminToasts clearParams={["created", "error", "updated"]} messages={toastMessages} />

      {workError ? <p role="alert" className="text-sm text-red-700">{getMusicBrainzWorkErrorMessage(workError.error)}
        {workError.existingCode ? <> <a className="underline" href={`/media/${encodeURIComponent(workError.existingCode)}`}>Открыть запись</a></> : null}
      </p> : null}
      {values?.id ? <input type="hidden" name="mediaItemId" value={values.id} /> : null}

      <fieldset
        className="grid gap-4 border-0 p-0 md:grid-cols-2"
        disabled={isSuggestingFranchises || isSavingWork}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={isEditing ? undefined : "admin-media-type"}>Тип медиа</Label>
          {isEditing ? (
            <div className="rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm font-medium text-stone-800">
              {selectedMediaTypeLabel}
            </div>
          ) : (
            <>
              <Select
                id="admin-media-type"
                name="mediaType"
                value={selectedMediaType}
                onChange={(event) => {
                  const nextMediaType = event.currentTarget.value as MediaType;

                  metadataRequestVersionRef.current += 1;
                  setSelectedMediaType(nextMediaType);
                  setWorkSearchQuery(null);
                  setWorkSelected(false);
                  setSelectedTitleSource(null);
                  setHasSelectedNewTitleSource(true);
                  setCanSearchCoverCandidates(false);
                  setSelectedMetadata(null);
                  setMetadataCandidateToken("");

                  if (
                    selectedMediaCarrierId &&
                    !mediaCarriers.some(
                      (carrier) =>
                        String(carrier.id) === selectedMediaCarrierId &&
                        carrier.mediaTypes.includes(nextMediaType),
                    )
                  ) {
                    setSelectedMediaCarrierId("");
                  }
                }}
                required
              >
                {mediaTypes.map((mediaType) => (
                  <option key={mediaType.code} value={mediaType.code}>
                    {mediaType.name}
                  </option>
                ))}
              </Select>
              <p className="text-xs text-stone-500">
                Тип выбирается при создании записи и потом не меняется
              </p>
            </>
          )}
        </div>

        <div className="min-w-0 flex flex-col gap-2 md:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="admin-media-title">Название</Label>
            {isEditing && !existingWorkAnchor ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={title.trim().length < 2}
                onClick={() => {
                  setTitleProviderSearchKey((key) => key + 1);
                  setIsTitleProviderSearchOpen(true);
                }}
              >
                <Search className="size-4" />
                Найти у провайдера
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {searchingWorks && !existingWorkAnchor ? (
              <SearchInput id="admin-media-title" name={hasWorkTitleField ? undefined : "title"} type="text" value={titleSearchValue} required={!hasWorkTitleField}
                containerClassName="flex-1" clearLabel="Очистить название"
                onChange={event => updateTitle(event.currentTarget.value)} />
            ) : (
              <Input id="admin-media-title" name="title" type="text" value={title} required
                onChange={event => updateTitle(event.currentTarget.value)} />
            )}
            {aliases.length === 0 ? (
              <MediaTitleAliasAddButton
                aliases={aliases}
                limit={maxTitleAliases}
                onChange={setAliases}
                tooltipVariant="admin"
              />
            ) : null}
          </div>
          <MediaTitleAliasFields
            aliases={aliases}
            idPrefix="admin-media-title-alias"
            limit={maxTitleAliases}
            onChange={setAliases}
            tooltipVariant="admin"
          />
          {selectedMediaType === "music" && !existingWorkAnchor && isTitleProviderSearchOpen ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Режим поиска музыки">
              <Button type="button" size="sm" variant={musicSearchMode === "artist" ? "default" : "outline"}
                aria-pressed={musicSearchMode === "artist"} onClick={() => {
                  setMusicSearchMode("artist");
                  setWorkSearchQuery(null);
                  setWorkSelected(false);
                }}>Исполнители</Button>
              <Button type="button" size="sm" variant={searchingWorks ? "default" : "outline"}
                aria-pressed={searchingWorks} onClick={() => {
                  setMusicSearchMode("work");
                  metadataRequestVersionRef.current += 1;
                  setSelectedTitleSource(null);
                  setHasSelectedNewTitleSource(true);
                  setSelectedMetadata(null);
                  setMetadataCandidateToken("");
                  setCanSearchCoverCandidates(false);
                }}>Произведения</Button>
            </div>
          ) : null}
          {searchingWorks && (isTitleProviderSearchOpen || existingWorkAnchor) ? (
            <MusicBrainzWorkPicker key={titleProviderSearchKey} query={titleSearchValue} existingAnchor={existingWorkAnchor} mediaItemId={values?.id}
              title={title} onTitleChange={setTitle} onCoverCandidatesChange={setWorkCoverCandidates}
              onTitleSelect={baseTitle => {
                setWorkSearchQuery(titleSearchValue);
                setWorkSelected(false);
                setTitle(baseTitle);
                setOriginalTitle("");
              }}
              onCompositionReady={year => {
                setWorkSelected(true);
                setReleaseYear(year ? String(year) : "");
              }} />
          ) : null}
          {isTitleProviderSearchOpen && !searchingWorks ? (
            <MediaTitleCandidatePicker
              key={titleProviderSearchKey}
              mediaType={selectedMediaType}
              query={title}
              onSelect={(candidate) => {
                const nextFields = getMediaTitleCandidateFormFields(
                  candidate,
                  { description, originalTitle, releaseYear, title },
                  false,
                );
                setTitle(nextFields.title);
                setOriginalTitle(nextFields.originalTitle);
                setReleaseYear(nextFields.releaseYear);
                setDescription(nextFields.description);
                setSelectedTitleSource({
                  provider: candidate.provider,
                  externalId: candidate.externalId,
                  token: candidate.titleSourceToken,
                });
                setHasSelectedNewTitleSource(true);
                setCanSearchCoverCandidates(true);
                const requestVersion = metadataRequestVersionRef.current + 1;
                metadataRequestVersionRef.current = requestVersion;
                setSelectedMetadata(null);
                setMetadataCandidateToken("");
                if (isEditing) setIsTitleProviderSearchOpen(false);

                void fetchMediaTitleMetadata(candidate, { enrichTitleFields: true })
                  .then((result) => {
                    if (metadataRequestVersionRef.current !== requestVersion) {
                      return;
                    }

                    if (result.error) {
                      setLocalErrorToast(createProviderErrorToast("metadata-select", result.error));
                      return;
                    }

                    if (!result.metadata) return;
                    if (candidate.provider === "bgg" && result.metadata.titleSourceToken) {
                      setSelectedTitleSource({ provider: "bgg", externalId: candidate.externalId, token: result.metadata.titleSourceToken });
                    }
                    const canonicalFields = getMediaTitleMetadataFormFields(
                      result.metadata.fields,
                      nextFields,
                      false,
                    );
                    setTitle(canonicalFields.title);
                    setOriginalTitle(canonicalFields.originalTitle);
                    setReleaseYear(canonicalFields.releaseYear);
                    setDescription(canonicalFields.description);
                    setAliases((current) => mergeMediaTitleMetadataAliases(
                      current,
                      result.metadata?.fields?.aliases,
                      maxTitleAliases,
                      {
                        title: canonicalFields.title,
                        originalTitle: canonicalFields.originalTitle || null,
                      },
                    ));
                    setSelectedMetadata(result.metadata);
                    if (!isEditing && result.metadata.suggestedFranchiseIds?.length) {
                      const suggestedFranchiseIds = result.metadata.suggestedFranchiseIds;
                      setSelectedFranchiseIds((current) => appendGenreSeriesSuggestions(current, suggestedFranchiseIds, franchiseOptions));
                      setFranchiseSelectResetKey((current) => current + 1);
                    }
                    setMetadataCandidateToken(result.metadata.metadataCandidateToken ?? "");
                  })
                  .catch(() => {
                    if (metadataRequestVersionRef.current === requestVersion) {
                      setLocalErrorToast(
                        createProviderErrorToast("metadata-select", "provider-unavailable"),
                      );
                    }
                  });
              }}
            />
          ) : null}
        </div>

        {searchingWorks ? <input type="hidden" name="originalTitle" value={originalTitle} /> : (<div className="flex flex-col gap-2 md:col-span-2">
          <Label htmlFor="admin-media-original-title">Оригинальное название</Label>
          <Input
            id="admin-media-original-title"
            name="originalTitle"
            type="text"
            value={originalTitle}
            onChange={(event) => {
              metadataRequestVersionRef.current += 1;
              setOriginalTitle(event.currentTarget.value);
              setSelectedTitleSource(null);
              setHasSelectedNewTitleSource(true);
              setSelectedMetadata(null);
              setMetadataCandidateToken("");
            }}
          />
        </div>)}

        <div className="grid gap-4 md:col-span-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_7rem]">
          <div className="flex flex-col gap-2">
            <Label htmlFor="admin-media-carrier">Носитель</Label>
            <Select
              id="admin-media-carrier"
              name="mediaCarrierId"
              value={selectedMediaCarrierId}
              onChange={(event) => setSelectedMediaCarrierId(event.currentTarget.value)}
            >
              <option value="">Не выбран</option>
              {availableMediaCarriers.map((carrier) => (
                <option key={carrier.id} value={carrier.id}>
                  {carrier.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="admin-media-franchise">Серия</Label>
          <div className="flex items-start gap-2">
            <SearchableFranchiseMultiSelect
              key={franchiseSelectResetKey}
              id="admin-media-franchise"
              name="franchiseIds"
              options={franchiseOptions}
              value={selectedFranchiseIds}
              onChange={setSelectedFranchiseIds}
            />
            <InlineFranchiseDialog
              options={franchiseOptions}
              onCreated={(franchise) => {
                setFranchiseOptions((currentFranchises) => {
                  const nextFranchises = currentFranchises.some(
                    (currentFranchise) => currentFranchise.id === franchise.id,
                  )
                    ? currentFranchises
                    : [...currentFranchises, franchise];

                  return [...nextFranchises].sort((left, right) =>
                    left.title.localeCompare(right.title, "ru"),
                  );
                });
                setSelectedFranchiseIds((currentIds) =>
                  currentIds.includes(String(franchise.id))
                    ? currentIds
                    : [...currentIds, String(franchise.id)],
                );
                setFranchiseSelectResetKey((currentKey) => currentKey + 1);
              }}
            />
            {canSuggestFranchises && selectedMediaType !== "boardgame" ? (
              <Tooltip
                label="Предложить серии"
                className="[&_[role=tooltip]]:left-auto [&_[role=tooltip]]:right-0 [&_[role=tooltip]]:translate-x-0"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-10 w-10 shrink-0"
                  aria-label="Предложить серии"
                  disabled={!title.trim() || isSuggestingFranchises}
                  onClick={() => void suggestFranchises()}
                >
                  <Sparkles className={isSuggestingFranchises ? "animate-pulse" : undefined} />
                </Button>
              </Tooltip>
            ) : null}
          </div>
          <FranchiseSuggestionStatus visible={isSuggestingFranchises} />
          </div>

          {searchingWorks ? <input type="hidden" name="releaseYear" value={releaseYear} /> : (<div className="flex flex-col gap-2">
          <Label htmlFor="admin-media-release-year">Год</Label>
          <Input
            id="admin-media-release-year"
            name="releaseYear"
            type="number"
            min="0"
            max="9999"
            className="w-28 max-w-full"
            value={releaseYear}
            onChange={(event) => {
              metadataRequestVersionRef.current += 1;
              setReleaseYear(event.currentTarget.value);
              setSelectedTitleSource(null);
              setHasSelectedNewTitleSource(true);
              setSelectedMetadata(null);
              setMetadataCandidateToken("");
            }}
          />
          </div>)}
        </div>

        {shouldCheckDuplicates ? <div className="md:col-span-2">
          <MediaItemDuplicateCheck
            metadataCandidateToken={metadataCandidateToken}
            titleSourceToken={selectedTitleSource?.token ?? ""}
            sourceChanged={hasSelectedNewTitleSource}
            mediaItemId={values?.id}
            mediaType={selectedMediaType}
            title={title}
            originalTitle={originalTitle}
            aliases={aliases}
            releaseYear={releaseYear}
            onBlockedChange={handleDuplicateBlockedChange}
          />
        </div> : null}

        <div className="flex flex-col gap-2 md:col-span-2">
          <Label htmlFor="admin-media-author">Автор</Label>
          <Select
            id="admin-media-author"
            name="authorId"
            defaultValue={values?.createdByAuthorId ?? ""}
            required={requireAuthor}
            disabled={requireAuthor && !hasAuthors}
          >
            {requireAuthor ? null : <option value="">Без автора</option>}
            {authors.map((author) => (
              <option key={author.id} value={author.id}>
                {author.isSystem ? `${author.name} (системный)` : author.name}
              </option>
            ))}
          </Select>
          {requireAuthor && !hasAuthors ? (
            <p className="text-xs text-stone-500">Сначала создай хотя бы одного автора.</p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 md:col-span-2">
          <Label htmlFor="admin-media-cover-file">Обложка</Label>
          <CoverPicker
            releaseCandidates={searchingWorks && workSelected ? workCoverCandidates : undefined}
            presentation={searchingWorks && workSelected ? "archive-tile" : "candidates"}
            canSearchCandidates={!searchingWorks && canSearchCoverCandidates}
            inputId="admin-media-cover-file"
            initialImageType={values?.coverImageType}
            initialPreviewUrl={values?.coverUrl ?? null}
            values={{
              title,
              originalTitle,
              mediaType: selectedMediaType,
              releaseYear,
              titleSource: searchingWorks ? null : selectedTitleSource,
            }}
            onFileRejected={(error) => {
              setLocalErrorToast({
                id: `${error}-${Date.now()}`,
                tone: "error",
                text: getAdminMediaErrorMessage(error) ?? "Не удалось выбрать обложку.",
              });
            }}
          />
          <p className="text-xs text-stone-500">JPG, PNG или WebP до 5 МБ.</p>
        </div>

        {searchingWorks ? <input type="hidden" name="description" value={description} /> : (<div className="flex flex-col gap-2 md:col-span-2">
          <Label htmlFor="admin-media-description">Описание</Label>
          <AutoResizeTextarea
            id="admin-media-description"
            name="description"
            value={description}
            onChange={(event) => setDescription(event.currentTarget.value)}
          />
        </div>)}

        <div className="md:col-span-2">
          <input type="hidden" name="metadataCandidateToken" value={metadataCandidateToken} />
          <input
            type="hidden"
            name="metadataTitleSourceToken"
            value={selectedTitleSource?.token ?? ""}
          />
          <input
            type="hidden"
            name="metadataSourceChanged"
            value={hasSelectedNewTitleSource ? "1" : ""}
          />
          {isEditing ? (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canRefreshMetadata || isRefreshingMetadata}
                onClick={() => void refreshMetadata()}
              >
                <RefreshCw className={isRefreshingMetadata ? "animate-spin" : undefined} />
                {isRefreshingMetadata ? "Обновляем факты" : "Обновить факты"}
              </Button>
              {!metadataRefreshSource ? (
                <span className="text-xs text-stone-500">
                  Источник будет найден по названию.
                </span>
              ) : null}
            </div>
          ) : null}
          <MediaMetadataFacts metadata={selectedMetadata} genres={selectedMetadata?.genres ?? []} showProviderGenres />
        </div>
      </fieldset>

      <div>
        <Button
          type="submit"
          disabled={(requireAuthor && !hasAuthors) || (shouldCheckDuplicates && duplicateBlocked) || (searchingWorks && !workSelected) || isSuggestingFranchises || isSavingWork}
        >
          <Save />
          {submitLabel}
        </Button>
      </div>
    </ImageUploadForm>
  );
}

function createProviderErrorToast(prefix: string, error: CoverRequestError): AdminToast {
  return {
    id: `${prefix}-${error}-${Date.now()}`,
    tone: "error",
    text: COVER_REQUEST_ERROR_MESSAGES[error],
  };
}
