"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  createEditorialCollection,
  deleteEditorialCollection,
  getEditorialCollectionById,
  setEditorialCollectionPublicationStatus,
  updateEditorialCollection,
} from "@/db/queries/editorial-collections";
import { detachCollectionEntry, reviewUserCollection } from "@/db/queries/user-collections";
import { getCollectionSettings } from "@/db/queries/collection-settings";
import { parseEditorialDocumentBlocks } from "@/lib/editorial-documents/model";
import { logActivity } from "@/lib/activity-logs/server";
import { requireAdminUser } from "@/lib/auth/admin-auth";
import { deleteCollectionImageBestEffort } from "@/lib/collections/images";

import { getErrorMessage, readUpload } from "@/lib/collections/form";

export type CollectionFormState = { error: string | null; submissionId: number };

function errorState(message: string): CollectionFormState {
  return { error: message, submissionId: Date.now() };
}

function parseId(value: FormDataEntryValue | null) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function revalidateCollection(slug?: string) {
  revalidatePath("/admin/collections");
  revalidatePath("/collections");
  if (slug) revalidatePath(`/collections/${slug}`);
}

export async function createCollectionAction(_state: CollectionFormState, form: FormData): Promise<CollectionFormState> {
  const admin = await requireAdminUser();
  let uploaded: string | null = null;
  try {
    const image = await readUpload(form, null);
    uploaded = image.uploaded;
    const collection = await createEditorialCollection({
      adminId: admin.id,
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? "").trim() || null,
      coverObjectKey: image.key,
      blocks: parseEditorialDocumentBlocks(String(form.get("blocks") ?? "[]"), await getCollectionSettings()),
    });
    revalidateCollection(collection.slug);
    await logActivity({ action: "collection.created", actorType: "admin", adminUserId: admin.id, entityType: "collection", entityId: collection.id, entityLabel: collection.title, message: "Подборка создана." });
    redirect(`/admin/collections/${collection.id}/edit?created=1`);
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    await deleteCollectionImageBestEffort(uploaded);
    console.error("Не удалось создать подборку.", error);
    return errorState(getErrorMessage(error));
  }
}

export async function updateCollectionAction(_state: CollectionFormState, form: FormData): Promise<CollectionFormState> {
  const admin = await requireAdminUser();
  const id = parseId(form.get("collectionId"));
  if (!id) return errorState("Некорректная подборка.");
  const current = await getEditorialCollectionById(id);
  if (!current || current.authorId !== null) return errorState("Подборка не найдена.");
  let uploaded: string | null = null;
  try {
    const image = await readUpload(form, current.coverObjectKey);
    uploaded = image.uploaded;
    const collection = await updateEditorialCollection(id, {
      adminId: admin.id,
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? "").trim() || null,
      coverObjectKey: image.key,
      blocks: parseEditorialDocumentBlocks(String(form.get("blocks") ?? "[]"), await getCollectionSettings()),
    });
    if (!collection) return errorState("Подборка не найдена.");
    if (current.coverObjectKey !== image.key) await deleteCollectionImageBestEffort(current.coverObjectKey);
    revalidateCollection(collection.slug);
    await logActivity({ action: "collection.updated", actorType: "admin", adminUserId: admin.id, entityType: "collection", entityId: collection.id, entityLabel: collection.title, message: "Подборка обновлена." });
    redirect(`/admin/collections/${collection.id}/edit?updated=1`);
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    await deleteCollectionImageBestEffort(uploaded);
    console.error("Не удалось обновить подборку.", error);
    return errorState(getErrorMessage(error));
  }
}

export async function toggleCollectionPublicationAction(form: FormData) {
  const admin = await requireAdminUser();
  const id = parseId(form.get("collectionId"));
  const status = form.get("status");
  if (!id || (status !== "private" && status !== "published")) redirect("/admin/collections?error=invalid");
  try {
    const collection = await setEditorialCollectionPublicationStatus(id, status, admin.id);
    if (!collection) redirect("/admin/collections?error=invalid");
    revalidateCollection(collection.slug);
    await logActivity({ action: status === "published" ? "collection.published" : "collection.unpublished", actorType: "admin", adminUserId: admin.id, entityType: "collection", entityId: collection.id, entityLabel: collection.title, message: status === "published" ? "Подборка опубликована." : "Подборка снята с публикации." });
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    const code = error instanceof Error && error.message === "empty"
      ? "empty"
      : error instanceof Error && error.message === "items-unpublished"
        ? "items-unpublished"
        : "status";
    redirect(`/admin/collections/${id}/edit?error=${code}`);
  }
  redirect(`/admin/collections/${id}/edit?status=${status}`);
}

export async function deleteCollectionAction(form: FormData) {
  const admin = await requireAdminUser();
  const id = parseId(form.get("collectionId"));
  if (!id) redirect("/admin/collections?error=invalid");
  const collection = await deleteEditorialCollection(id);
  if (!collection) redirect("/admin/collections?error=invalid");
  await deleteCollectionImageBestEffort(collection.coverObjectKey);
  revalidateCollection(collection.slug);
  await logActivity({ action: "collection.deleted", actorType: "admin", adminUserId: admin.id, entityType: "collection", entityId: collection.id, entityLabel: collection.title, message: "Подборка удалена." });
  redirect("/admin/collections?deleted=1");
}

export async function reviewCollectionAction(form: FormData) {
  const admin = await requireAdminUser();
  const id = parseId(form.get("collectionId"));
  const version = parseId(form.get("version"));
  const decision = form.get("decision");
  const reason = form.get("reason")
  const requestedPage = Number(form.get("page"))
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 1 && requestedPage <= 1_000_000 ? requestedPage : 1
  const queue = page > 1 ? `/admin/collections/review?page=${page}` : "/admin/collections/review"
  const withParam = (key: string, value = "1") => `${queue}${queue.includes("?") ? "&" : "?"}${key}=${value}`
  if (!id || !version || (decision !== "approve" && decision !== "reject")) redirect(withParam("error", "invalid"))
  let rejectReason: string | null = null
  if (decision === "reject") {
    if (reason == null) rejectReason = "Подборка возвращена на доработку."
    else if (typeof reason !== "string" || !reason.trim() || reason.length > 1000) {
      redirect(`/admin/collections/${id}/preview?error=reason`)
    } else rejectReason = reason.trim()
  }
  try {
    await reviewUserCollection(id, version, admin.id, rejectReason)
  } catch (error) {
    console.error("reviewUserCollection", error)
    redirect(withParam("error", "review"))
  }
  revalidateCollection()
  revalidatePath("/admin/collections/review")
  revalidatePath("/admin", "layout")
  revalidatePath("/collections/[slug]", "page")
  redirect(withParam(decision === "approve" ? "published" : "rejected"))
}

export async function detachCollectionEntryAction(form: FormData) {
  const admin = await requireAdminUser();
  const id = parseId(form.get("collectionId"));
  const version = parseId(form.get("version"));
  const mediaId = parseId(form.get("mediaItemId"));
  if (!id || !version || !mediaId) redirect("/admin/collections?error=invalid");
  try {
    const slug = await detachCollectionEntry({ id, version }, mediaId, admin.id);
    revalidateCollection(slug);
  } catch (error) {
    if (!(error instanceof Error && error.message === "conflict")) throw error;
  }
  revalidatePath(`/admin/media/${mediaId}/edit`);
}
