"use client";

import Link from "next/link";
import { AlertTriangle, ChevronDown, ListPlus, Loader2, Pencil, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { CoverPicker } from "@/components/ui/cover-picker";
import { appendGenreSeriesSuggestions } from "@/lib/media/genre-series-suggestions";
import { FranchiseSuggestionStatus } from "@/components/ui/franchise-suggestion-status";
import { ArchiveSelect } from "@/components/ui/archive-select";
import { Input, Label, Textarea } from "@/components/ui/form";
import type { MediaMetadataFactsValue } from "@/components/ui/media-metadata-facts";
import type { SignedCoverCandidate } from "@/lib/covers/types";
import { MusicBrainzWorkPicker } from "@/components/ui/musicbrainz-work-picker";
import { getMusicBrainzWorkErrorMessage } from "@/lib/media/musicbrainz-work-errors";
import { MediaTitleCandidatePicker } from "@/components/ui/media-title-candidate-picker";
import {
  MediaTitleAliasAddButton,
  MediaTitleAliasFields,
} from "@/components/ui/media-title-alias-fields";
import { RatingExperienceFields } from "@/components/ui/rating-experience-fields";
import { RatingScoreButtons } from "@/components/ui/rating-score-buttons";
import { SearchableFranchiseMultiSelect } from "@/components/ui/searchable-franchise-multi-select";
import type { getFranchiseOptions } from "@/db/queries/franchises";
import type { getMediaCarrierOptions } from "@/db/queries/media-carriers";
import type { getMediaTypeOptions } from "@/db/queries/media-types";
import { cn } from "@/lib/common/utils";
import { runServerActionWithImageUploadGuard } from "@/components/forms/image-upload-form";
import type { MediaTitleCandidate, MediaTitleMetadata, SignedMediaTitleCandidate } from "@/lib/covers/types";
import {
  COVER_REQUEST_ERROR_MESSAGES,
  getAggregatedProviderRequestError,
  isCoverRequestError,
  type CoverRequestError,
  type ProviderRequestError,
} from "@/lib/covers/provider-errors";
import { getMediaMetadataRefreshSource } from "@/lib/media/metadata-refresh-source";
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
import { resolveCoverUrl } from "@/lib/services/minio";
import { AuthorToasts, type AuthorToast } from "../author-toasts";
import { InlineFranchiseDialog } from "./inline-franchise-dialog";
import { MediaItemTagPicker } from "./media-item-tag-picker";
import { getAuthorMediaFormErrorMessage } from "./messages";

type MediaItemFormValues = {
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
};

export type MediaItemFormAction = (formData: FormData) =>
  | void
  | { error: string | null; existingCode?: string }
  | Promise<void | { error: string | null; existingCode?: string }>;

import { NewEntryRelationshipFields } from "./new-entry-relationship-fields";

type MediaItemFormProps = {
  action: MediaItemFormAction;
  submitLabel: string;
  franchises: Awaited<ReturnType<typeof getFranchiseOptions>>;
  mediaCarriers: Awaited<ReturnType<typeof getMediaCarrierOptions>>;
  mediaTypes: Awaited<ReturnType<typeof getMediaTypeOptions>>;
  cancelHref?: string;
  canCreateFranchise?: boolean;
  canManageFranchises?: boolean;
  canSetEntryRelationship?: boolean;
  createAndSubmitLabel?: string;
  errorParamName?: string;
  errorRedirectTo?: string;
  publishedSuccessRedirectTo?: string;
  submittedSuccessRedirectTo?: string;
  values?: MediaItemFormValues;
  metadata?: MediaMetadataFactsValue | null;
  onCancel?: () => void;
  successRedirectTo?: string;
  error?: string;
  maxTitleAliases: number;
  titleAliasTooltipSide?: "bottom" | "left" | "right" | "top";
  canSuggestFranchises?: boolean;
  deferDetailsUntilProviderTitle?: boolean;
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

type LocalMediaDuplicateMatch = {
  id: number;
  code: string;
  title: string;
  originalTitle: string | null;
  mediaType: string;
  releaseYear: number | null;
};

type LocalMediaDuplicatesResponse = {
  matches?: LocalMediaDuplicateMatch[];
  exactMatchIds?: number[];
  acknowledgementToken?: string;
};

const LOCAL_DUPLICATE_SEARCH_DELAY_MS = 350;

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

async function fetchLocalMediaDuplicates(input: {
  metadataCandidateToken: string;
  titleSourceToken: string;
  sourceChanged: boolean;
  aliases: string[];
  mediaItemId?: number;
  mediaType: MediaType;
  originalTitle: string;
  releaseYear: string;
  title: string;
}) {
  const response = await fetch("/api/media-item-duplicates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    return null;
  }

  const data = (await response.json().catch(() => ({}))) as LocalMediaDuplicatesResponse;

  return {
    matches: data.matches ?? [],
    exactMatchIds: data.exactMatchIds ?? [],
    acknowledgementToken: data.acknowledgementToken ?? "",
  };
}

export function MediaItemForm({
  action,
  submitLabel,
  cancelHref = "/author/media",
  franchises,
  mediaCarriers,
  mediaTypes,
  canCreateFranchise = false,
  canManageFranchises = false,
  canSetEntryRelationship = false,
  createAndSubmitLabel,
  errorParamName,
  errorRedirectTo,
  publishedSuccessRedirectTo,
  submittedSuccessRedirectTo,
  values,
  metadata = null,
  onCancel,
  successRedirectTo,
  maxTitleAliases,
  titleAliasTooltipSide = "bottom",
  canSuggestFranchises = false,
  deferDetailsUntilProviderTitle = false,
}: MediaItemFormProps) {
  const isEditing = Boolean(values?.id);
  const authorCreationRequestIdRef = useRef<string | null>(null);
  const [actionState, formAction, isSubmitting] = useActionState(
    async (_state: { error: string | null; existingCode?: string }, formData: FormData) => {
      if (!isEditing) {
        authorCreationRequestIdRef.current ??= crypto.randomUUID();
        formData.set("authorCreationRequestId", authorCreationRequestIdRef.current);
      }
      return runServerActionWithImageUploadGuard<{ error: string | null; existingCode?: string }>(
        async () => {
          const result = await action(formData)
          return { error: result?.error ?? null, existingCode: result?.existingCode }
        },
        () => ({ error: "cover-too-large" }),
      )
    },
    { error: null },
  );
  const [submissionIntent, setSubmissionIntent] = useState<"draft" | "submit">("draft");
  const [selectedMediaType, setSelectedMediaType] = useState<MediaType>(
    values?.mediaType ?? mediaTypes[0]?.code ?? "",
  );
  const selectedMediaTypeLabel = selectedMediaType
    ? getMediaTypeLabel(selectedMediaType, mediaTypes)
    : "Тип не выбран";
  const [title, setTitle] = useState(values?.title ?? "");
  const [originalTitle, setOriginalTitle] = useState(values?.originalTitle ?? "");
  const [aliases, setAliases] = useState(values?.aliases ?? []);
  const hasEditedAutomaticAliasesRef = useRef(false);
  const [description, setDescription] = useState(values?.description ?? "");
  const [releaseYear, setReleaseYear] = useState(() =>
    values?.releaseYear != null
      ? String(values.releaseYear)
      : isEditing
        ? ""
        : String(new Date().getFullYear()),
  );
  const [initialRatingScore, setInitialRatingScore] = useState<number | null>(null);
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

  const [detailsMode, setDetailsMode] = useState<"provider" | "manual" | null>(null);
  const [archiveTileReady, setArchiveTileReady] = useState(false);
  const [manualFormKey, setManualFormKey] = useState(0);
  const showFormDetails = !deferDetailsUntilProviderTitle || isEditing || detailsMode !== null;
  const showManualIdentityFields = !searchingWorks && (!deferDetailsUntilProviderTitle || isEditing || detailsMode === "manual");
  const canAddTitleAlias = showManualIdentityFields || selectedTitleSource !== null;
  const [titleProviderSearchKey, setTitleProviderSearchKey] = useState(0);
  const [isRefreshingMetadata, setIsRefreshingMetadata] = useState(false);
  const [selectedMediaCarrierId, setSelectedMediaCarrierId] = useState(() => {
    if (values?.mediaCarrierId) {
      return String(values.mediaCarrierId);
    }

    return selectedMediaType === "game"
      ? String(mediaCarriers.find((carrier) => carrier.code === "pc")?.id ?? "")
      : "";
  });
  const [selectedFranchiseIds, setSelectedFranchiseIds] = useState(
    values?.franchiseIds?.map(String) ?? [],
  );
  const [franchiseOptions, setFranchiseOptions] = useState(franchises);
  const [franchiseSelectResetKey, setFranchiseSelectResetKey] = useState(0);
  const [isSuggestingFranchises, setIsSuggestingFranchises] = useState(false);
  const [localErrorToast, setLocalErrorToast] = useState<AuthorToast | null>(null);
  const [duplicateMatches, setDuplicateMatches] = useState<LocalMediaDuplicateMatch[]>([]);
  const [duplicateExactMatchIds, setDuplicateExactMatchIds] = useState<number[]>([]);
  const [duplicateCheckToken, setDuplicateCheckToken] = useState("");
  const [duplicateSearchResultKey, setDuplicateSearchResultKey] = useState("");
  const [duplicateStatus, setDuplicateStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);
  const availableMediaCarriers = useMemo(
    () => mediaCarriers.filter((carrier) => carrier.mediaTypes.includes(selectedMediaType)),
    [mediaCarriers, selectedMediaType],
  );
  const longestCarrierLabel = useMemo(
    () => ["Не выбран", ...availableMediaCarriers.map((carrier) => carrier.name)]
      .reduce((longest, label) => (label.length > longest.length ? label : longest), ""),
    [availableMediaCarriers],
  );
  const rawActionErrorMessage = getAuthorMediaFormErrorMessage(actionState.error ?? undefined);
  const actionErrorMessage = rawActionErrorMessage && actionState.error?.startsWith("cover-")
    ? `${rawActionErrorMessage} Запись пока не сохранена — попробуй ещё раз.`
    : rawActionErrorMessage;
  const toastMessages = [
    ...(localErrorToast ? [localErrorToast] : []),
    ...(actionErrorMessage
      ? [{ id: `submit-${actionState.error}`, tone: "error", text: actionErrorMessage } satisfies AuthorToast]
      : []),
  ];
  const metadataRefreshSource = getMediaMetadataRefreshSource({
    mediaType: selectedMediaType,
    titleSource: selectedTitleSource,
    metadata: selectedMetadata,
  });
  const canRefreshMetadata = !searchingWorks && (Boolean(metadataRefreshSource) || title.trim().length >= 2);
  const selectedReleaseYear = /^\d+$/.test(releaseYear) ? Number(releaseYear) : null;
  const duplicateSearchInput = useMemo(
    () => ({
      metadataCandidateToken,
      titleSourceToken: selectedTitleSource?.token ?? "",
      sourceChanged: hasSelectedNewTitleSource,
      aliases: aliases.map((alias) => alias.trim()),
      mediaItemId: values?.id,
      mediaType: selectedMediaType,
      originalTitle: originalTitle.trim(),
      releaseYear: releaseYear.trim(),
      title: title.trim(),
    }),
    [metadataCandidateToken, selectedTitleSource?.token, hasSelectedNewTitleSource, aliases, originalTitle, releaseYear, selectedMediaType, title, values?.id],
  );
  const duplicateSearchKey = useMemo(
    () => JSON.stringify(duplicateSearchInput),
    [duplicateSearchInput],
  );
  const canSearchLocalDuplicates =
    !searchingWorks && duplicateSearchInput.mediaType.trim().length > 0 &&
    duplicateSearchInput.title.length >= 2;
  const isDuplicateSearchCurrent =
    canSearchLocalDuplicates && duplicateSearchResultKey === duplicateSearchKey && duplicateStatus === "ready";
  const visibleDuplicateMatches = isDuplicateSearchCurrent ? duplicateMatches : [];
  const visibleExactMatchIds = useMemo(
    () => new Set(isDuplicateSearchCurrent ? duplicateExactMatchIds : []),
    [duplicateExactMatchIds, isDuplicateSearchCurrent],
  );
  const exactDuplicateMatches = visibleDuplicateMatches.filter((match) =>
    visibleExactMatchIds.has(match.id),
  );
  const possibleDuplicateMatches = visibleDuplicateMatches.filter(
    (match) => !visibleExactMatchIds.has(match.id),
  );
  const hasExactDuplicateMatches = exactDuplicateMatches.length > 0;
  const hasPossibleDuplicateMatches = possibleDuplicateMatches.length > 0;
  const isDuplicateSearchLoading =
    canSearchLocalDuplicates &&
    (duplicateStatus === "loading" ||
      (duplicateStatus !== "error" && duplicateSearchResultKey !== duplicateSearchKey));
  const showResolvedSections = !deferDetailsUntilProviderTitle || isEditing || (
    showFormDetails
    && !isDuplicateSearchLoading
    && (detailsMode === "manual" || (archiveTileReady && Boolean(selectedMetadata)))
  );
  const isDuplicateSubmissionBlocked =
    ((searchingWorks && !workSelected) || isDuplicateSearchLoading ||
      hasExactDuplicateMatches ||
      (hasPossibleDuplicateMatches && !duplicateAcknowledged));
  const canSearchCoverCandidatesForCurrentTitle = canSearchCoverCandidates;
  const submissionStatusLabel = isEditing
    ? "Сохраняем изменения…"
    : submissionIntent === "submit"
      ? "Отправляем запись…"
      : "Сохраняем черновик…";

  useEffect(() => {
    if (!canSearchLocalDuplicates) {
      return;
    }

    let isActive = true;
    const timeoutId = window.setTimeout(() => {
      setDuplicateStatus("loading");

      void fetchLocalMediaDuplicates(duplicateSearchInput)
        .then((result) => {
          if (!isActive) {
            return;
          }

          if (!result) {
            setDuplicateMatches([]);
            setDuplicateExactMatchIds([]);
            setDuplicateCheckToken("");
            setDuplicateSearchResultKey("");
            setDuplicateStatus("error");
            return;
          }

          setDuplicateMatches(result.matches);
          setDuplicateExactMatchIds(result.exactMatchIds);
          setDuplicateCheckToken(result.acknowledgementToken);
          setDuplicateSearchResultKey(duplicateSearchKey);
          setDuplicateStatus("ready");
        })
        .catch(() => {
          if (!isActive) {
            return;
          }

          setDuplicateMatches([]);
          setDuplicateExactMatchIds([]);
          setDuplicateCheckToken("");
          setDuplicateSearchResultKey("");
          setDuplicateStatus("error");
        });
    }, LOCAL_DUPLICATE_SEARCH_DELAY_MS);

    return () => {
      isActive = false;
      window.clearTimeout(timeoutId);
    };
  }, [canSearchLocalDuplicates, duplicateSearchInput, duplicateSearchKey]);

  function selectMediaType(nextMediaType: MediaType) {
    metadataRequestVersionRef.current += 1;
    setSelectedMediaType(nextMediaType);
    setWorkSearchQuery(null);
    setWorkSelected(false);
    setSelectedTitleSource(null);
    setHasSelectedNewTitleSource(true);
    setDuplicateAcknowledged(false);
    setDuplicateStatus("idle");
    setCanSearchCoverCandidates(false);
    setSelectedMetadata(null);
    setMetadataCandidateToken("");

    const selectedCarrierSupportsNextMediaType = mediaCarriers.some(
      (carrier) =>
        String(carrier.id) === selectedMediaCarrierId &&
        carrier.mediaTypes.includes(nextMediaType),
    );

    if (nextMediaType === "game") {
      if (!selectedCarrierSupportsNextMediaType) {
        setSelectedMediaCarrierId(
          String(mediaCarriers.find((carrier) => carrier.code === "pc")?.id ?? ""),
        );
      }
    } else {
      setSelectedMediaCarrierId("");
    }
  }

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

  function startManualEntry() {
    setWorkSearchQuery(null);
    setMusicSearchMode("artist");
    setWorkSelected(false);
    metadataRequestVersionRef.current += 1;
    setTitle("");
    setOriginalTitle("");
    setAliases([]);
    hasEditedAutomaticAliasesRef.current = false;
    setDescription("");
    setReleaseYear("");
    setInitialRatingScore(null);
    setCanSearchCoverCandidates(false);
    setSelectedMetadata(null);
    setMetadataCandidateToken("");
    setSelectedTitleSource(null);
    setHasSelectedNewTitleSource(true);
    setArchiveTileReady(false);
    setSelectedFranchiseIds([]);
    setFranchiseSelectResetKey((key) => key + 1);
    setDuplicateMatches([]);
    setDuplicateExactMatchIds([]);
    setDuplicateCheckToken("");
    setDuplicateSearchResultKey("");
    setDuplicateStatus("idle");
    setDuplicateAcknowledged(false);
    setSelectedMediaCarrierId(
      selectedMediaType === "game"
        ? String(mediaCarriers.find((carrier) => carrier.code === "pc")?.id ?? "")
        : "",
    );
    setManualFormKey((key) => key + 1);
    setDetailsMode("manual");
  }

  function updateTitle(nextTitle: string) {
    metadataRequestVersionRef.current += 1;
    setTitle(nextTitle);
    if (searchingWorks && !existingWorkAnchor && (workSearchQuery !== null || !nextTitle.trim())) {
      setWorkSearchQuery(null);
      setTitleProviderSearchKey(key => key + 1);
      setWorkSelected(false);
      setOriginalTitle("");
      setReleaseYear("");
    }
    if (nextTitle.trim() === "") {
      if (!isEditing) {
        setAliases([]);
        hasEditedAutomaticAliasesRef.current = false;
      }
      setDetailsMode(null);
      setArchiveTileReady(false);
    }
    setSelectedTitleSource(null);
    setHasSelectedNewTitleSource(true);
    setDuplicateAcknowledged(false);
    setDuplicateStatus("idle");
    setCanSearchCoverCandidates(isEditing);
    setSelectedMetadata(null);
    setMetadataCandidateToken("");
  }

  function updateAliases(nextAliases: string[]) {
    if (!showManualIdentityFields) {
      hasEditedAutomaticAliasesRef.current = true;
    }
    setAliases(nextAliases);
    setDuplicateAcknowledged(false);
    setDuplicateStatus("idle");
  }

  return (
    <form
      action={formAction}
      aria-busy={isSubmitting}
      className={deferDetailsUntilProviderTitle ? "flex flex-col pb-4 sm:pb-5" : "grid gap-5"}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        const submitter = event.nativeEvent.submitter;

        if (submitter instanceof HTMLButtonElement && submitter.name) {
          formData.set(submitter.name, submitter.value);
        }

        startTransition(() => formAction(formData));
      }}
    >
      <AuthorToasts messages={toastMessages} />

      {actionState.error?.includes("music-work") ? <p role="alert" className="text-sm text-red-700">{getMusicBrainzWorkErrorMessage(actionState.error)}
        {actionState.existingCode ? <> <a className="underline" href={`/media/${encodeURIComponent(actionState.existingCode)}`}>Открыть запись</a></> : null}
      </p> : null}
      {values?.id ? <input type="hidden" name="mediaItemId" value={values.id} /> : null}
      {successRedirectTo ? (
        <input type="hidden" name="successRedirectTo" value={successRedirectTo} />
      ) : null}
      {submittedSuccessRedirectTo ? (
        <input type="hidden" name="submittedSuccessRedirectTo" value={submittedSuccessRedirectTo} />
      ) : null}
      {publishedSuccessRedirectTo ? (
        <input type="hidden" name="publishedSuccessRedirectTo" value={publishedSuccessRedirectTo} />
      ) : null}
      {errorRedirectTo ? (
        <input type="hidden" name="errorRedirectTo" value={errorRedirectTo} />
      ) : null}
      {errorParamName ? (
        <input type="hidden" name="errorParamName" value={errorParamName} />
      ) : null}
      {!isEditing ? (
        <>
          <input type="hidden" name="mediaDuplicateCheckToken" value={duplicateCheckToken} />
        </>
      ) : null}

      <fieldset
        className="grid gap-4 border-0 p-0 transition-opacity sm:grid-cols-2 lg:grid-cols-3 disabled:opacity-60"
        disabled={isSuggestingFranchises || isSubmitting}
      >
        <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
          <Label id="author-media-type-label" htmlFor={isEditing ? undefined : "author-media-type"}>
            Тип медиа
          </Label>
          {isEditing ? (
            <div className="rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm font-medium text-stone-800">
              {selectedMediaTypeLabel}
            </div>
          ) : (
            <>
              <input
                id="author-media-type"
                name="mediaType"
                required
                type="hidden"
                value={selectedMediaType}
              />
              <div
                aria-labelledby="author-media-type-label"
                className="flex flex-wrap gap-2"
              >
                {mediaTypes.map((mediaType) => (
                  <button
                    key={mediaType.code}
                    type="button"
                    className={cn(
                      "rounded-md border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950",
                      selectedMediaType === mediaType.code
                        ? "border-stone-950 bg-stone-950 text-stone-50"
                        : "border-stone-200 bg-white text-stone-700 hover:border-stone-400 hover:bg-stone-50 hover:text-stone-950",
                    )}
                    aria-pressed={selectedMediaType === mediaType.code}
                    onClick={() => selectMediaType(mediaType.code)}
                  >
                    {mediaType.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="min-w-0 flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="author-media-title">Название</Label>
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
            <span className="relative block min-w-0 flex-1">
              <Input
                id="author-media-title"
                data-search-input=""
                name={hasWorkTitleField ? undefined : "title"}
                type="text"
                required={!hasWorkTitleField}
                value={titleSearchValue}
                placeholder={detailsMode === "manual" ? undefined : "найти по названию"}
                className="pr-10"
                onChange={(event) => updateTitle(event.currentTarget.value)}
              />
              {titleSearchValue.length > 0 ? (
                <button
                  type="button"
                  aria-label="Очистить название"
                  onClick={() => updateTitle("")}
                  className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-stone-500 transition-colors hover:bg-stone-200/70 hover:text-stone-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              ) : null}
            </span>
            {canAddTitleAlias && aliases.length === 0 ? (
              <MediaTitleAliasAddButton
                aliases={aliases}
                limit={maxTitleAliases}
                onChange={updateAliases}
                archiveTooltipSide={titleAliasTooltipSide}
              />
            ) : null}
          </div>
          <MediaTitleAliasFields
            aliases={aliases}
            canAddAlias={canAddTitleAlias}
            idPrefix="author-media-title-alias"
            limit={maxTitleAliases}
            onChange={updateAliases}
            archiveTooltipSide={titleAliasTooltipSide}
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
                setDetailsMode("manual");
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
                setDuplicateAcknowledged(false);
                setDuplicateStatus("idle");
                setCanSearchCoverCandidates(true);
                setDetailsMode("provider");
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
                    if (!hasEditedAutomaticAliasesRef.current) {
                      setAliases((current) => mergeMediaTitleMetadataAliases(
                        current,
                        result.metadata?.fields?.aliases,
                        maxTitleAliases,
                        {
                          title: canonicalFields.title,
                          originalTitle: canonicalFields.originalTitle || null,
                        },
                      ));
                    }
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

        {showFormDetails ? <>
        {(showManualIdentityFields || (selectedMediaType === "game" && showResolvedSections)) ? (
        <div className={`grid items-start gap-4 sm:col-span-2 lg:col-span-3 ${showManualIdentityFields ? (selectedMediaType === "game" ? "grid-cols-[minmax(0,1fr)_7rem_max-content]" : "grid-cols-[minmax(0,1fr)_7rem]") : ""}`}>
          {showManualIdentityFields ? <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="author-media-original-title">
              Оригинальное название
            </Label>
            <Input
              id="author-media-original-title"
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
                setDuplicateAcknowledged(false);
                setDuplicateStatus("idle");
              }}
            />
          </div> : null}
          {showManualIdentityFields ? <div className="flex flex-col gap-2">
            <Label htmlFor="author-media-release-year">
              Год
            </Label>
            <Input
              id="author-media-release-year"
              name="releaseYear"
              type="number"
              min="0"
              max="9999"
              className="w-full"
              value={releaseYear}
              onChange={(event) => {
                metadataRequestVersionRef.current += 1;
                setReleaseYear(event.currentTarget.value);
                setSelectedTitleSource(null);
                setHasSelectedNewTitleSource(true);
                setSelectedMetadata(null);
                setMetadataCandidateToken("");
                setDuplicateAcknowledged(false);
                setDuplicateStatus("idle");
              }}
            />
          </div> : null}
          {selectedMediaType === "game" ? (
            <div className={showManualIdentityFields ? "flex w-max flex-col gap-2" : "flex w-full min-w-0 flex-col gap-2"}>
              <Label>
                Платформа
              </Label>
              <div className={showManualIdentityFields ? "grid w-max" : "grid w-full"}>
                <span
                  aria-hidden="true"
                  className="invisible col-start-1 row-start-1 inline-flex h-10 items-center gap-2 whitespace-nowrap px-3 font-mono text-xs uppercase tracking-[0.12em]"
                >
                  {longestCarrierLabel}
                  <span className="size-3.5 shrink-0" />
                </span>
                <input type="hidden" name="mediaCarrierId" value={selectedMediaCarrierId} />
                <ArchiveSelect
                  ariaLabel="Платформа"
                  className="col-start-1 row-start-1 w-full"
                  triggerClassName="h-10 w-full min-w-0 justify-between"
                  options={[
                    { value: "", label: "Не выбран" },
                    ...availableMediaCarriers.map((carrier) => ({
                      value: String(carrier.id),
                      label: carrier.name,
                    })),
                  ]}
                  value={selectedMediaCarrierId}
                  onChange={setSelectedMediaCarrierId}
                />
              </div>
            </div>
          ) : null}
        </div>
        ) : null}

        {showManualIdentityFields ? (
        <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
          <Label htmlFor="author-media-description">
            Описание
          </Label>
          <Textarea
            id="author-media-description"
            name="description"
            rows={5}
            value={description}
            onChange={(event) => setDescription(event.currentTarget.value)}
          />
        </div>
        ) : (
          <>
            <input type="hidden" name="originalTitle" value={originalTitle} />
            <input type="hidden" name="releaseYear" value={releaseYear} />
            <input type="hidden" name="description" value={description} />
          </>
        )}

        {canSearchLocalDuplicates && (isDuplicateSearchLoading || duplicateStatus === "error" || visibleDuplicateMatches.length > 0) ? (
          <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
            {isDuplicateSearchLoading ? (
              <div
                role="status"
                aria-live="polite"
                className="overflow-hidden rounded-md border border-sky-300 bg-sky-50 text-sky-950 shadow-sm"
              >
                <div className="flex items-center gap-2 px-3 py-2">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sky-600 text-white">
                    <Loader2 className="size-4 animate-spin" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">
                      Проверяем архив
                    </span>
                    <span className="block truncate text-xs text-sky-800">
                      Ищем уже опубликованные тайтлы с похожим названием
                    </span>
                  </span>
                </div>
                <div className="h-1.5 max-w-full overflow-hidden bg-sky-200 [contain:paint]">
                  <div className="title-search-progress h-full w-2/5 rounded-r-full bg-sky-600 shadow-[0_0_14px_rgba(37,99,235,0.45)]" />
                </div>
              </div>
            ) : null}

            {duplicateStatus === "error" ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Не удалось проверить архив. При сохранении проверим еще раз.
              </p>
            ) : null}

            {visibleDuplicateMatches.length > 0 ? (
              <div
                className={cn(
                  "rounded-md border p-3",
                  hasExactDuplicateMatches
                    ? "border-red-300 bg-red-50 text-red-950"
                    : "border-amber-300 bg-amber-50 text-amber-950",
                )}
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold">
                      Похоже, это уже есть в архиве
                    </h3>
                  </div>
                </div>

                <div className="mt-3 grid gap-2">
                  {visibleDuplicateMatches.map((match) => {
                    const isExactMatch = visibleExactMatchIds.has(match.id);

                    return (
                      <div
                        key={match.id}
                        className="grid gap-2 rounded-md border border-white/70 bg-white/80 p-2 text-stone-950 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold">
                              {match.title}
                            </span>
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em]",
                                isExactMatch
                                  ? "bg-red-100 text-red-700"
                                  : "bg-amber-100 text-amber-700",
                              )}
                            >
                              {isExactMatch ? "точное совпадение" : "похоже"}
                            </span>
                          </div>
                          <div className="mt-1 truncate text-xs text-stone-500">
                            {[match.originalTitle, match.releaseYear].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                        <Link
                          href={`/media/${match.code}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          Открыть запись
                        </Link>
                      </div>
                    );
                  })}
                </div>

                {hasExactDuplicateMatches ? (
                  <p className="mt-3 text-xs font-medium">
                    Создание заблокировано: совпали тип медиа, название и год.
                  </p>
                ) : (
                  <label className="mt-3 flex items-start gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      name="mediaDuplicateAcknowledged"
                      value="1"
                      checked={duplicateAcknowledged}
                      onChange={(event) => setDuplicateAcknowledged(event.currentTarget.checked)}
                      className="mt-0.5 size-4 rounded border-stone-300"
                    />
                    <span>
                      Я проверил похожие записи и создаю другой тайтл.
                    </span>
                  </label>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className={`flex flex-col sm:col-span-2 lg:col-span-3 ${showManualIdentityFields || selectedMediaType === "game" || isDuplicateSearchLoading || duplicateStatus === "error" || visibleDuplicateMatches.length > 0 ? "gap-2" : "-mt-3"}`}>
          <CoverPicker
            releaseCandidates={searchingWorks && workSelected ? workCoverCandidates : undefined}
            key={manualFormKey}
            onArchiveTileChange={setArchiveTileReady}
            canSearchCandidates={!searchingWorks && canSearchCoverCandidatesForCurrentTitle}
            inputId="author-media-cover-file"
            presentation="archive-tile"
            initialImageType={values?.coverImageType}
            initialPreviewUrl={resolveCoverUrl(values?.coverUrl ?? null)}
            values={{
              title,
              originalTitle,
              description,
              mediaType: selectedMediaType,
              mediaTypeLabel: selectedMediaTypeLabel,
              releaseYear,
              titleSource: searchingWorks ? null : selectedTitleSource,
            }}
            onFileRejected={(error) => {
              setLocalErrorToast({
                id: `${error}-${Date.now()}`,
                tone: "error",
                text: getAuthorMediaFormErrorMessage(error) ?? "Не удалось выбрать обложку.",
              });
            }}
            thumbnailClassName="h-28 w-20 object-cover"
          />
        </div>

        <div className="sm:col-span-2 lg:col-span-3">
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
        </div>
        {showResolvedSections && (canManageFranchises || !isEditing) ? (
          <details className="group rounded-md border border-stone-300/80 bg-stone-50/50 sm:col-span-2 lg:col-span-3">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm font-medium text-stone-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950 [&::-webkit-details-marker]:hidden">
              <ListPlus className="size-4 text-stone-500" aria-hidden="true" />
              Дополнительные сведения
              <ChevronDown className="ml-auto size-4 text-stone-500 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="flex flex-col gap-4 border-t border-stone-200 px-3 py-3">
              {canManageFranchises ? (
                <div className="flex w-full min-w-0 flex-col gap-2">
                  <Label htmlFor="author-media-franchise">
                    Серия
                  </Label>
                  <div className="flex w-full items-start gap-2">
                    <SearchableFranchiseMultiSelect
                      key={franchiseSelectResetKey}
                      id="author-media-franchise"
                      name="franchiseIds"
                      options={franchiseOptions}
                      value={selectedFranchiseIds}
                      onChange={setSelectedFranchiseIds}
                    />
                    {canCreateFranchise ? (
                      <InlineFranchiseDialog
                        options={franchiseOptions.filter(
                          (franchise) => franchise.publicationStatus === "published",
                        )}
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
                    ) : null}
                    {canSuggestFranchises && selectedMediaType !== "boardgame" ? (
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
                    ) : null}
                  </div>
                  <FranchiseSuggestionStatus visible={isSuggestingFranchises} />
                </div>
              ) : null}
              {!isEditing ? (
                <div className="w-full min-w-0">
                  <MediaItemTagPicker key={manualFormKey} disabled={isSubmitting} />
                </div>
              ) : null}
              {!isEditing && canSetEntryRelationship ? <NewEntryRelationshipFields key={manualFormKey} /> : null}
            </div>
          </details>
        ) : null}

        {showResolvedSections && !isEditing ? (
          <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
            <div className="rounded-md border border-stone-300/80 bg-stone-50/50 p-3">
              <div className="flex flex-col gap-5">
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-500">
                    Моя оценка
                  </span>
                </div>
                {initialRatingScore !== null ? (
                  <input type="hidden" name="ratingScore" value={initialRatingScore / 10} />
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <RatingScoreButtons
                    progressive
                    selectedScore={initialRatingScore}
                    variant="archive"
                    onScoreClick={setInitialRatingScore}
                  />
                </div>
                <RatingExperienceFields releaseYear={selectedReleaseYear} variant="archive" />
              </div>
            </div>
          </div>
        ) : null}
        </> : null}
      </fieldset>

      {showResolvedSections && isSubmitting ? (
        <div
          className="flex items-center gap-3 rounded-md border border-amber-300/80 bg-amber-50/80 px-3 py-2.5 text-sm text-stone-700 shadow-sm"
          role="status"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-stone-950 text-stone-50">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          </span>
          <span>
            <span className="block font-medium text-stone-950">{submissionStatusLabel}</span>
            <span className="block text-xs text-stone-500">Пожалуйста, не закрывайте страницу.</span>
          </span>
        </div>
      ) : null}

      {!showFormDetails ? (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-8">
          <span className="inline-flex items-center justify-self-end gap-2 text-sm text-stone-500">
            <Search className="size-4" aria-hidden="true" />
            Не нашли нужное?
          </span>
          <Button type="button" variant="outline" onClick={startManualEntry}>
            <Pencil aria-hidden="true" />
            Добавить вручную
          </Button>
          <span />
        </div>
      ) : null}

      {showResolvedSections ? <div className={`flex flex-wrap gap-2 ${deferDetailsUntilProviderTitle ? "pt-4" : ""}`}>
        {deferDetailsUntilProviderTitle ? null : (
        <Button
          type="submit"
          name="intent"
          value="draft"
          disabled={isDuplicateSubmissionBlocked || isSuggestingFranchises || isSubmitting}
          onClick={() => setSubmissionIntent("draft")}
        >
          {isSubmitting && submissionIntent === "draft" ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : null}
          {isSubmitting && submissionIntent === "draft" ? submissionStatusLabel : submitLabel}
        </Button>
        )}
        {createAndSubmitLabel ? (
          <Button
            type="submit"
            variant="positive"
            name="intent"
            value="submit"
            disabled={isDuplicateSubmissionBlocked || isSuggestingFranchises || isSubmitting}
            onClick={() => setSubmissionIntent("submit")}
          >
            {isSubmitting && submissionIntent === "submit" ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : null}
            {isSubmitting && submissionIntent === "submit"
              ? submissionStatusLabel
              : createAndSubmitLabel}
          </Button>
        ) : null}
        {onCancel ? (
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={onCancel}>
            Отмена
          </Button>
        ) : (
          <Link
            aria-disabled={isSubmitting}
            href={cancelHref}
            className={cn(
              buttonVariants({ variant: "outline" }),
              isSubmitting && "pointer-events-none opacity-50",
            )}
          >
            Отмена
          </Link>
        )}
      </div> : null}
    </form>
  );
}

function createProviderErrorToast(prefix: string, error: CoverRequestError): AuthorToast {
  return {
    id: `${prefix}-${error}-${Date.now()}`,
    tone: "error",
    text: COVER_REQUEST_ERROR_MESSAGES[error],
  };
}
