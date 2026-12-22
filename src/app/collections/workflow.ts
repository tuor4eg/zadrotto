"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { changeOwnedCollection } from "@/db/queries/user-collections";
import { getCurrentAuthor } from "@/lib/auth/author-auth";
import { deleteCollectionImageBestEffort } from "@/lib/collections/images";

export async function collectionWorkflow(form: FormData) {
  const author = await getCurrentAuthor();
  if (!author) redirect("/collections");
  const mine = "/collections?tab=mine";
  const action = form.get("action");
  const id = Number(form.get("id"));
  const version = Number(form.get("version"));
  if ((action !== "submit" && action !== "unpublish" && action !== "delete") ||
      ![id, version].every(n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647)) {
    redirect(mine + "&workflowError=conflict");
  }
  let collection;
  try {
    collection = await changeOwnedCollection(author.id, { id, version }, action);
  } catch (error) {
    if (!(error instanceof Error) || !["conflict", "empty", "items-unpublished"].includes(error.message)) throw error;
    redirect(mine + "&workflowError=" + error.message);
  }
  if (action === "delete") await deleteCollectionImageBestEffort(collection.coverObjectKey);
  for (const path of ["/", "/collections", "/feed", "/admin/collections/review", `/collections/${collection.slug}`]) {
    revalidatePath(path);
  }
  redirect(action === "unpublish" ? `/collections/${collection.slug}/edit` : mine);
}
