"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { createMediaItemQuote, deleteMediaItemQuote, updateMediaItemQuote } from "@/db/queries/media-item-quotes";
import { requireAdminUser } from "@/lib/auth/admin-auth";
import { parseQuote } from "@/lib/media/quotes";

function validId(id: number) {
  return Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
}

export async function changeQuoteAction(mediaItemId: number, id: number | null, operation: "save" | "delete", data: FormData) {
  await requireAdminUser();
  if (!validId(mediaItemId) || (id !== null && !validId(id))) notFound();
  const path = `/admin/media/${mediaItemId}/edit`;
  let saved = false;
  try {
    if (operation === "delete" && id !== null) {
      saved = Boolean(await deleteMediaItemQuote(mediaItemId, id));
    } else if (operation === "save") {
      const input = parseQuote(data);
      if (input) saved = Boolean(id === null
        ? await createMediaItemQuote(mediaItemId, input)
        : await updateMediaItemQuote(mediaItemId, id, input));
    }
  } catch (error) {
    console.error("Ошибка изменения цитаты", error);
  }
  if (saved) {
    revalidatePath(path);
    revalidatePath("/media/[code]", "page");
  }
  redirect(`${path}?tab=quotes&quoteResult=${saved ? "ok" : "error"}`);
}
