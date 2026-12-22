"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { CollectionFormState } from "@/app/admin/(protected)/collections/actions";
import { getCollectionSettings } from "@/db/queries/collection-settings";
import { changeOwnedCollection, getOwnedCollection, saveUserCollection } from "@/db/queries/user-collections";
import { getCurrentAuthor } from "@/lib/auth/author-auth";
import { getErrorMessage, readUpload } from "@/lib/collections/form";
import { deleteCollectionImageBestEffort } from "@/lib/collections/images";
import { parseEditorialDocumentBlocks } from "@/lib/editorial-documents/model";

function failure(error: string): CollectionFormState {
  return { error, submissionId: Date.now() };
}

const conflict = "Подборка изменилась или недоступна для редактирования. Обновите страницу.";

export async function saveUserCollectionAction(
  target: { slug: string; version: number } | null,
  _state: CollectionFormState,
  form: FormData,
): Promise<CollectionFormState> {
  const author = await getCurrentAuthor();
  if (!author) return failure("Войдите в аккаунт, чтобы сохранить подборку.");
  const current = target ? await getOwnedCollection(target.slug, author.id) : null;
  if (target && (!current || current.version !== target.version || !["draft", "rejected", "approved"].includes(current.reviewStatus))) {
    return failure(conflict);
  }

  let uploaded: string | null = null;
  let saved;
  try {
    const blocks = parseEditorialDocumentBlocks(String(form.get("blocks") ?? "[]"), await getCollectionSettings());
    const image = await readUpload(form, current?.coverObjectKey ?? null);
    uploaded = image.uploaded;
    saved = await saveUserCollection(author.id, {
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? "").trim() || null,
      coverObjectKey: image.key,
      blocks,
    }, current ? { id: current.id, version: current.version } : undefined);
  } catch (error) {
    await deleteCollectionImageBestEffort(uploaded);
    const code = error instanceof Error ? error.message : "";
    if (code === "conflict") return failure(conflict);
    if (code === "empty") return failure("Добавьте хотя бы одну запись.");
    if (code.startsWith("items-unpublished")) return failure("Некоторые записи больше недоступны. Обновите подборку.");
    console.error("Не удалось сохранить подборку автора.", error);
    return failure(getErrorMessage(error));
  }

  if (current && current.coverObjectKey !== saved.coverObjectKey) {
    await deleteCollectionImageBestEffort(current.coverObjectKey);
  }
  if (form.get("intent") === "publish" && (saved.reviewStatus === "draft" || saved.reviewStatus === "rejected")) {
    try {
      saved = await changeOwnedCollection(author.id, { id: saved.id, version: saved.version }, "submit");
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (code === "empty") redirect(`/collections/${saved.slug}/edit`);
      if (code === "items-unpublished" || code === "conflict") redirect(`/collections/${saved.slug}/edit`);
      throw error;
    }
  }
  revalidatePath("/collections");
  revalidatePath(`/collections/${saved.slug}`);
  revalidatePath(`/collections/${saved.slug}/edit`);
  revalidatePath("/admin/collections/review");
  revalidatePath("/admin", "layout");
  if (form.get("intent") === "publish") {
    redirect(saved.reviewStatus === "approved" ? `/collections/${saved.slug}` : "/collections?tab=mine");
  }
  redirect(saved.reviewStatus === "pending" ? "/collections?tab=mine" : `/collections/${saved.slug}/edit?saved=1`);
}
