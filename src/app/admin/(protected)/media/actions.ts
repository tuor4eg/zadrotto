"use server";

import { MusicBrainzWorkError, prepareMusicBrainzWorkForm } from "@/db/queries/musicbrainz-works";
import type { DbTransaction } from "@/db/transaction";

import { validateBookFormMutation, isBookSnapshotValidationError } from "@/lib/providers/book-form-mutation";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { authorExistsById } from "@/db/queries/authors";
import { getCoverSettings } from "@/db/queries/cover-settings";
import { getArchiveSettings } from "@/db/queries/archive-settings";
import { franchiseIdsExist } from "@/db/queries/franchises";
import { getMediaCarrierSupportedMediaTypesById } from "@/db/queries/media-carriers";
import {
  deleteMediaItemMetadata,
  setMediaItemMetadataSearchDisabled,
  upsertMediaItemMetadata,
} from "@/db/queries/media-item-metadata";
import { mediaTypeExistsByCode } from "@/db/queries/media-types";
import {
  createAdminMediaItem,
  deleteAdminUnpublishedMediaItemWithRelatedData,
  getAdminMediaItemIdentityById,
  updateAdminMediaItem,
  updateAdminMediaItemPublicationStatus,
} from "@/db/queries/media-items";
import {
  normalizeOptionalFormString,
  parseOptionalPositiveInteger,
  parsePositiveIntegerList,
  parseOptionalReleaseYear,
} from "@/lib/forms/author-media";
import { validateMediaCarrierForMediaType } from "@/lib/forms/media-carrier";
import { requireAdminUser } from "@/lib/auth/admin-auth";
import { getAdminFormErrorCode } from "@/lib/common/app-error-messages";
import {
  deleteUploadedCoverFilesIfNeeded,
  isS3ObjectKey,
  resolveCoverUpload,
} from "@/lib/covers/storage";
import type { CoverSourceInput } from "@/lib/covers/types";
import { generateEntityCode } from "@/lib/common/generated-code";
import { logActivity } from "@/lib/activity-logs/server";
import {
  resolveMediaMetadataFormMutation,
  type MediaMetadataFormMutation,
} from "@/lib/media/metadata-form-mutation";
import { validateMediaItemDuplicateCheck } from "@/lib/media/validate-media-item-duplicate-check";
import { hasMediaItemDuplicateIdentityChanged } from "@/lib/media/media-item-duplicate-identity";
import { normalizeMediaItemTitleAliases } from "@/lib/media/title-aliases";
import { isMediaTypeCode, type MediaType } from "@/lib/media/types";

function getFormString(formData: FormData, key: string) {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
}

function parseMediaType(value: string): MediaType | null {
  return isMediaTypeCode(value) ? value : null;
}

function parseRequiredMediaItemId(value: string) {
  const parsedValue = parseOptionalPositiveInteger(value);

  return parsedValue.ok && parsedValue.value !== null
    ? { ok: true as const, value: parsedValue.value }
    : { ok: false as const };
}

function getOptionalCoverFile(formData: FormData) {
  const value = formData.get("coverFile");

  return value instanceof File && value.size > 0 ? value : null;
}

function getOptionalCoverCandidateToken(formData: FormData) {
  return normalizeOptionalFormString(getFormString(formData, "coverCandidateToken"));
}

function getOptionalMetadataCandidateToken(formData: FormData) {
  return normalizeOptionalFormString(getFormString(formData, "metadataCandidateToken"));
}

function shouldRemoveCover(formData: FormData) {
  return getFormString(formData, "coverAction") === "remove";
}

function readMediaForm(
  formData: FormData,
  options?: { mediaType?: MediaType; requireAuthor?: boolean },
) {
  const title = getFormString(formData, "title");
  const mediaType = options?.mediaType ?? parseMediaType(getFormString(formData, "mediaType"));
  const releaseYear = parseOptionalReleaseYear(getFormString(formData, "releaseYear"));
  const franchiseIds = parsePositiveIntegerList(formData.getAll("franchiseIds"));
  const mediaCarrierId = parseOptionalPositiveInteger(getFormString(formData, "mediaCarrierId"));
  const authorId = parseOptionalPositiveInteger(getFormString(formData, "authorId"));

  if (!title || !mediaType) {
    return { ok: false as const, error: "required" };
  }

  if (!releaseYear.ok) {
    return { ok: false as const, error: "invalid-year" };
  }

  if (!franchiseIds.ok) {
    return { ok: false as const, error: "invalid-franchise" };
  }

  if (!mediaCarrierId.ok) {
    return { ok: false as const, error: "invalid-carrier" };
  }

  if (!authorId.ok) {
    return { ok: false as const, error: "invalid-author" };
  }

  if (options?.requireAuthor && authorId.value === null) {
    return { ok: false as const, error: "author-required" };
  }

  const originalTitle = normalizeOptionalFormString(getFormString(formData, "originalTitle"));
  const aliases = normalizeMediaItemTitleAliases(
    formData.getAll("titleAliases").filter((value): value is string => typeof value === "string"),
    { title, originalTitle },
  );

  return {
    ok: true as const,
    value: {
      title,
      originalTitle,
      aliases,
      description: normalizeOptionalFormString(getFormString(formData, "description")),
      mediaType,
      franchiseIds: franchiseIds.value,
      mediaCarrierId: mediaCarrierId.value,
      authorId: authorId.value,
      releaseYear: releaseYear.value,
    },
  };
}

async function areKnownFranchises(franchiseIds: number[]) {
  return franchiseIdsExist(franchiseIds);
}

async function isKnownAuthor(authorId: number | null) {
  return authorId === null || authorExistsById(authorId);
}

async function isKnownMediaType(mediaType: MediaType) {
  return mediaTypeExistsByCode(mediaType);
}

async function validateMediaCarrier(input: {
  mediaCarrierId: number | null;
  mediaType: MediaType;
}) {
  const mediaCarrierMediaTypes = input.mediaCarrierId
    ? await getMediaCarrierSupportedMediaTypesById(input.mediaCarrierId)
    : null;

  return validateMediaCarrierForMediaType({
    mediaCarrierId: input.mediaCarrierId,
    mediaCarrierMediaTypes,
    mediaType: input.mediaType,
  });
}

function revalidateMediaSurfaces(input: {
  id: number;
  code: string;
  franchises: { id: number; code: string }[];
}) {
  revalidatePath("/admin/media");
  revalidatePath(`/admin/media/${input.id}/edit`);
  revalidatePath("/admin/series");
  revalidatePath("/admin/media-review");
  revalidatePath(`/admin/media-review/${input.id}`);
  revalidatePath("/author/media");
  revalidatePath(`/author/media/${input.id}`);
  revalidatePath(`/author/media/${input.id}/edit`);
  revalidatePath("/", "layout");
  revalidatePath("/archive");
  revalidatePath(`/media/${input.code}`);

  for (const franchise of input.franchises) {
    revalidatePath(`/admin/series/${franchise.id}/edit`);
  }
}

function getCoverSourceFromItem(item: {
  coverSourceProvider: string | null;
  coverSourceExternalId: string | null;
  coverSourcePageUrl: string | null;
  coverAttribution: CoverSourceInput["attribution"];
  coverImageType: CoverSourceInput["imageType"];
}): CoverSourceInput {
  return {
    provider: item.coverSourceProvider as CoverSourceInput["provider"],
    externalId: item.coverSourceExternalId,
    pageUrl: item.coverSourcePageUrl,
    attribution: item.coverAttribution,
    imageType: item.coverImageType,
  };
}

async function getMediaItemMetadataMutation(formData: FormData, expectedMediaType: MediaType) {
  const mutation = resolveMediaMetadataFormMutation({
    expectedMediaType,
    metadataCandidateToken: getOptionalMetadataCandidateToken(formData),
    titleSourceToken:
      normalizeOptionalFormString(getFormString(formData, "metadataTitleSourceToken")),
    sourceChanged: getFormString(formData, "metadataSourceChanged") === "1",
  });
  return validateBookFormMutation(mutation,expectedMediaType);
}

async function saveMediaItemMetadataMutation(
  mutation: Exclude<MediaMetadataFormMutation, { type: "reject" }>,
  mediaItemId: number,
  transaction?:DbTransaction,
) {
  if (mutation.type === "keep") {
    return;
  }

  if (mutation.type === "delete") {
    await deleteMediaItemMetadata(mediaItemId);
    return;
  }

  await upsertMediaItemMetadata({
    requestProviderParts: true,
    mediaItemId,
    facts: mutation.facts,
    snapshotReferences: mutation.snapshotReferences,
    sourceProvider: mutation.sourceProvider,
    sourceExternalId: mutation.sourceExternalId,
    sourceUrl: mutation.sourceUrl,
    fetchedAt: mutation.fetchedAt,
  },transaction);
}

export async function updateAdminMediaItemAction(formData: FormData) {
  const adminUser = await requireAdminUser();

  const mediaItemId = parseRequiredMediaItemId(getFormString(formData, "mediaItemId"));
  const removeCover = shouldRemoveCover(formData);

  if (!mediaItemId.ok) {
    redirect("/admin/media?error=invalid-media");
  }

  const existingItem = await getAdminMediaItemIdentityById(mediaItemId.value);

  if (!existingItem) {
    redirect("/admin/media?error=invalid-media");
  }

  const form = readMediaForm(formData, {
    mediaType: existingItem.mediaType,
    requireAuthor: true,
  });

  if (!form.ok) {
    redirect(`/admin/media/${mediaItemId.value}/edit?error=${form.error}`);
  }

  const { maxTitleAliases } = await getArchiveSettings();

  if (form.value.aliases.length > maxTitleAliases) {
    redirect(`/admin/media/${mediaItemId.value}/edit?error=too-many-aliases-${maxTitleAliases}`);
  }

  let musicWork;
  try {
    musicWork = await prepareMusicBrainzWorkForm(formData, form.value.mediaType, mediaItemId.value);
  } catch (error) {
    if (error instanceof MusicBrainzWorkError) return { error: error.code, existingCode: error.existingCode };
    throw error;
  }
  const shouldCheckDuplicates = Boolean(getFormString(formData, "metadataTitleSourceToken")) ||
    hasMediaItemDuplicateIdentityChanged(existingItem, form.value);
  if (!musicWork && shouldCheckDuplicates) {
    const duplicateCheck = await validateMediaItemDuplicateCheck(formData, {
      ...form.value,
      excludeMediaItemId: mediaItemId.value,
    });

    if (!duplicateCheck.ok) {
      redirect(`/admin/media/${mediaItemId.value}/edit?error=${duplicateCheck.error}`);
    }
  }

  const metadataMutation = musicWork ? { type: "keep" as const } : await getMediaItemMetadataMutation(formData, form.value.mediaType);

  if (metadataMutation.type === "reject") {
    redirect(`/admin/media/${mediaItemId.value}/edit?error=invalid-metadata`);
  }

  if (!(await areKnownFranchises(form.value.franchiseIds))) {
    redirect(`/admin/media/${mediaItemId.value}/edit?error=invalid-franchise`);
  }

  if (!(await isKnownMediaType(form.value.mediaType))) {
    redirect(`/admin/media/${mediaItemId.value}/edit?error=required`);
  }

  const mediaCarrier = await validateMediaCarrier(form.value);

  if (!mediaCarrier.ok) {
    redirect(`/admin/media/${mediaItemId.value}/edit?error=${mediaCarrier.error}`);
  }

  if (!(await isKnownAuthor(form.value.authorId))) {
    redirect(`/admin/media/${mediaItemId.value}/edit?error=invalid-author`);
  }

  const coverSettings = await getCoverSettings();
  const cover = await resolveCoverUpload({
    mediaItemCode: existingItem.code,
    coverFile: removeCover ? null : getOptionalCoverFile(formData),
    candidateToken: removeCover ? null : getOptionalCoverCandidateToken(formData),
    maxBytes: coverSettings.coverMaxBytes,
  });

  if (!cover.ok) {
    redirect(`/admin/media/${mediaItemId.value}/edit?error=${cover.error}`);
  }

  const nextCoverUrl = removeCover ? null : (cover.coverUrl ?? existingItem.coverUrl);
  const nextCoverThumbUrl = removeCover
    ? null
    : (cover.coverThumbUrl ?? existingItem.coverThumbUrl);
  const nextCoverSource =
    removeCover || cover.coverUrl ? cover.source : getCoverSourceFromItem(existingItem);


  try {
    const updatedItem = await updateAdminMediaItem({
      afterWrite: musicWork ?? (metadataMutation.type === "upsert" && metadataMutation.snapshotReferences
        ? (tx,id)=>saveMediaItemMetadataMutation(metadataMutation,id,tx) : undefined),
      mediaItemId: mediaItemId.value,
      coverUrl: nextCoverUrl,
      coverThumbUrl: nextCoverThumbUrl,
      coverSource: nextCoverSource,
      ...form.value,
    });

    if (!updatedItem) {
      redirect("/admin/media?error=invalid-media");
    }
  } catch (error) {
    console.error(error);
    if (cover.coverUrl) await deleteUploadedCoverFilesIfNeeded({coverUrl:cover.coverUrl,coverThumbUrl:cover.coverThumbUrl}).catch(console.error);
    if (error instanceof MusicBrainzWorkError) return { error: error.code, existingCode: error.existingCode };
    redirect(`/admin/media/${mediaItemId.value}/edit?error=${isBookSnapshotValidationError(error)?"invalid-metadata":getAdminFormErrorCode(error)}`);
  }

  if (metadataMutation.type !== "upsert" || !metadataMutation.snapshotReferences) await saveMediaItemMetadataMutation(metadataMutation, mediaItemId.value);

  if ((removeCover || cover.coverUrl) && isS3ObjectKey(existingItem.coverUrl)) {
    try {
      await deleteUploadedCoverFilesIfNeeded({
        coverUrl: existingItem.coverUrl,
        coverThumbUrl: existingItem.coverThumbUrl,
      });
    } catch {
      redirect(`/admin/media/${mediaItemId.value}/edit?error=cover-delete`);
    }
  }


  const nextIdentity = await getAdminMediaItemIdentityById(mediaItemId.value);

  if (nextIdentity) {
    revalidateMediaSurfaces(nextIdentity);
    await logActivity({
      action: "media.updated",
      actorType: "admin",
      adminUserId: adminUser.id,
      entityType: "media-item",
      entityId: mediaItemId.value,
      entityLabel: form.value.title,
      message: "Запись изменена.",
      metadata: {
        mediaType: form.value.mediaType,
        franchiseIds: form.value.franchiseIds,
        mediaCarrierId: form.value.mediaCarrierId,
        authorId: form.value.authorId,
      },
    });

    for (const franchise of existingItem.franchises) {
      if (!nextIdentity.franchises.some((nextFranchise) => nextFranchise.id === franchise.id)) {
        revalidatePath(`/admin/series/${franchise.id}/edit`);
      }
    }
  }

  redirect(`/admin/media/${mediaItemId.value}/edit?updated=1`);
}

export async function createAdminMediaItemAction(formData: FormData) {
  const adminUser = await requireAdminUser();

  const form = readMediaForm(formData, { requireAuthor: true });

  if (!form.ok) {
    redirect(`/admin/media/new?error=${form.error}`);
  }

  const { maxTitleAliases } = await getArchiveSettings();

  if (form.value.aliases.length > maxTitleAliases) {
    redirect(`/admin/media/new?error=too-many-aliases-${maxTitleAliases}`);
  }

  let musicWork;
  try {
    musicWork = await prepareMusicBrainzWorkForm(formData, form.value.mediaType);
  } catch (error) {
    if (error instanceof MusicBrainzWorkError) return { error: error.code, existingCode: error.existingCode };
    throw error;
  }
  const metadataMutation = musicWork ? { type: "keep" as const } : await getMediaItemMetadataMutation(formData, form.value.mediaType);

  if (metadataMutation.type === "reject") {
    redirect("/admin/media/new?error=invalid-metadata");
  }

  if (form.value.authorId === null) {
    redirect("/admin/media/new?error=author-required");
  }

  if (!(await areKnownFranchises(form.value.franchiseIds))) {
    redirect("/admin/media/new?error=invalid-franchise");
  }

  if (!(await isKnownMediaType(form.value.mediaType))) {
    redirect("/admin/media/new?error=required");
  }

  const mediaCarrier = await validateMediaCarrier(form.value);

  if (!mediaCarrier.ok) {
    redirect(`/admin/media/new?error=${mediaCarrier.error}`);
  }

  if (!(await isKnownAuthor(form.value.authorId))) {
    redirect("/admin/media/new?error=invalid-author");
  }

  const duplicateCheck = musicWork ? null : await validateMediaItemDuplicateCheck(formData, form.value);

  if (duplicateCheck && !duplicateCheck.ok) {
    redirect(`/admin/media/new?error=${duplicateCheck.error}`);
  }

  const code = generateEntityCode({
    type: form.value.mediaType,
    name: form.value.title,
    uniqueId: randomUUID().slice(0, 8),
  });
  const coverSettings = await getCoverSettings();
  const cover = await resolveCoverUpload({
    mediaItemCode: code,
    coverFile: getOptionalCoverFile(formData),
    candidateToken: getOptionalCoverCandidateToken(formData),
    maxBytes: coverSettings.coverMaxBytes,
  });

  if (!cover.ok) {
    redirect(`/admin/media/new?error=${cover.error}`);
  }

  let item;

  try {
    const { authorId, ...mediaInput } = form.value;

    item = await createAdminMediaItem({
      afterWrite: musicWork ?? (metadataMutation.type === "upsert" && metadataMutation.snapshotReferences
        ? (tx,id)=>saveMediaItemMetadataMutation(metadataMutation,id,tx) : undefined),
      authorId,
      code,
      coverUrl: cover.coverUrl,
      coverThumbUrl: cover.coverThumbUrl,
      coverSource: cover.source,
      ...mediaInput,
    });
  } catch (error) {
    await deleteUploadedCoverFilesIfNeeded({
      coverUrl: cover.coverUrl,
      coverThumbUrl: cover.coverThumbUrl,
    }).catch(console.error);
    console.error(error);
    if (error instanceof MusicBrainzWorkError) return { error: error.code, existingCode: error.existingCode };
    redirect(`/admin/media/new?error=${isBookSnapshotValidationError(error)?"invalid-metadata":getAdminFormErrorCode(error)}`);
  }

  if (metadataMutation.type !== "upsert" || !metadataMutation.snapshotReferences) await saveMediaItemMetadataMutation(metadataMutation, item.id);

  const identity = await getAdminMediaItemIdentityById(item.id);

  if (identity) {
    revalidateMediaSurfaces(identity);
  }

  await logActivity({
    action: "media.created",
    actorType: "admin",
    adminUserId: adminUser.id,
    entityType: "media-item",
    entityId: item.id,
    entityLabel: form.value.title,
    message: "Запись создана.",
    metadata: {
      mediaType: form.value.mediaType,
      franchiseIds: form.value.franchiseIds,
      mediaCarrierId: form.value.mediaCarrierId,
      authorId: form.value.authorId,
    },
  });

  redirect(`/admin/media/${item.id}/edit?created=1`);
}

export async function deleteAdminMediaItemAction(formData: FormData) {
  const adminUser = await requireAdminUser();

  const mediaItemId = parseRequiredMediaItemId(getFormString(formData, "mediaItemId"));

  if (!mediaItemId.ok) {
    redirect("/admin/media?error=invalid-media");
  }

  const existingItem = await getAdminMediaItemIdentityById(mediaItemId.value);

  if (!existingItem) {
    redirect("/admin/media?error=invalid-media");
  }

  let deletedItem;

  try {
    deletedItem = await deleteAdminUnpublishedMediaItemWithRelatedData(mediaItemId.value);
  } catch (error) {
    console.error(error);
    redirect(`/admin/media?error=${error instanceof Error && error.message === "collection-reference" ? "collection-reference" : getAdminFormErrorCode(error)}`);
  }

  if (!deletedItem) {
    redirect("/admin/media?error=published-delete");
  }

  if (isS3ObjectKey(existingItem.coverUrl)) {
    try {
      await deleteUploadedCoverFilesIfNeeded({
        coverUrl: existingItem.coverUrl,
        coverThumbUrl: existingItem.coverThumbUrl,
      });
    } catch (error) {
      console.error(error);
    }
  }

  await Promise.all(deletedItem.partCovers.map((cover) => deleteUploadedCoverFilesIfNeeded(cover).catch(console.error)));

  revalidateMediaSurfaces(existingItem);
  await logActivity({
    action: "media.deleted",
    actorType: "admin",
    adminUserId: adminUser.id,
    entityType: "media-item",
    entityId: existingItem.id,
    entityLabel: existingItem.title,
    message: "Непубличная запись удалена вместе со связанными материалами.",
    metadata: {
      publicationStatus: existingItem.publicationStatus,
    },
  });
  redirect("/admin/media?deleted=1");
}

export async function updateAdminMediaItemPublicationStatusAction(formData: FormData) {
  const adminUser = await requireAdminUser();

  const mediaItemId = parseRequiredMediaItemId(getFormString(formData, "mediaItemId"));
  const nextStatus = getFormString(formData, "nextStatus");

  if (!mediaItemId.ok || (nextStatus !== "private" && nextStatus !== "published")) {
    redirect("/admin/media?error=invalid-media");
  }

  let item;

  try {
    item = await updateAdminMediaItemPublicationStatus({
      mediaItemId: mediaItemId.value,
      nextStatus,
    });
  } catch (error) {
    console.error(error);
    redirect(`/admin/media/${mediaItemId.value}/edit?error=${error instanceof Error && error.message === "collection-reference" ? "collection-reference" : getAdminFormErrorCode(error)}`);
  }

  if (!item) {
    redirect("/admin/media?error=invalid-media");
  }

  revalidateMediaSurfaces(item);
  await logActivity({
    action: nextStatus === "published" ? "media.published" : "media.unpublished",
    actorType: "admin",
    adminUserId: adminUser.id,
    entityType: "media-item",
    entityId: item.id,
    entityLabel: item.title,
    message: nextStatus === "published" ? "Запись опубликована." : "Запись снята с публикации.",
  });
  redirect(
    `/admin/media/${mediaItemId.value}/edit?updated=${
      nextStatus === "published" ? "published" : "unpublished"
    }`,
  );
}

export async function setAdminMediaMetadataSearchAction(formData: FormData) {
  const adminUser = await requireAdminUser();
  const id = parseRequiredMediaItemId(getFormString(formData, "mediaItemId"));
  if (!id.ok) redirect("/admin/media?error=invalid-media");
  const disabled = getFormString(formData, "metadataSearchDisabled") === "on";
  const item = await setMediaItemMetadataSearchDisabled(id.value, disabled);
  if (!item) redirect("/admin/media?error=invalid-media");
  await logActivity({
    action: "media.updated", actorType: "admin", adminUserId: adminUser.id,
    entityType: "media-item", entityId: item.id, entityLabel: item.title,
    message: disabled ? "Автоматический поиск метаданных отключён." : "Автоматический поиск метаданных включён.",
    metadata: { metadataSearchDisabled: disabled },
  });
  revalidatePath(`/admin/media/${id.value}/edit`);
  redirect(`/admin/media/${id.value}/edit?updated=1`);
}
