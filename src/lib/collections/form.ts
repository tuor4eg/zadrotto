import { uploadCollectionImage } from "./images";

export function getErrorMessage(error: unknown) {
  const code = error instanceof Error ? error.message : "save";
  if (code === "title") return "Укажите название подборки.";
  if (code === "description-length") return "Описание должно быть не длиннее 10 000 символов.";
  if (code === "comment-length") return "Комментарий к записи должен быть не длиннее 1 000 символов.";
  if (code.startsWith("blocks-limit:")) return `В подборке может быть не больше ${code.split(":")[1]} блоков.`;
  if (code.startsWith("media-blocks-limit:")) return `В подборке может быть не больше ${code.split(":")[1]} записей.`;
  if (code === "blocks-invalid") return "Содержимое подборки повреждено. Обновите страницу и попробуйте снова.";
  if (code === "group-empty") return "Добавьте хотя бы одну запись в набор или удалите пустой набор.";
  if (code === "group-title-length") return "Заголовок набора должен быть не длиннее 200 символов.";
  if (code === "group-description-length") return "Описание набора должно быть не длиннее 5 000 символов.";
  if (code === "heading-empty") return "Заполните пустой заголовок.";
  if (code === "text-empty") return "Заполните пустой текстовый блок.";
  if (code === "heading-length") return "Заголовок раздела должен быть не длиннее 200 символов.";
  if (code === "text-length") return "Текстовый блок должен быть не длиннее 5 000 символов.";
  if (code.startsWith("items-unpublished:")) return `Некоторые записи больше не опубликованы: ${code.slice(18) || "неизвестные записи"}.`;
  if (code === "image-too-large") return "Обложка должна быть не больше 5 МБ.";
  if (code === "image-invalid") return "Нужен корректный файл JPG, PNG или WebP.";
  return "Не удалось сохранить подборку. Подробности записаны в журнал сервера.";
}

export async function readUpload(form: FormData, currentKey: string | null) {
  if (form.get("removeImage") === "1") return { key: null, uploaded: null };
  const file = form.get("imageFile");
  if (!(file instanceof File) || file.size === 0) return { key: currentKey, uploaded: null };
  const result = await uploadCollectionImage(file);
  if (!result.ok) throw new Error(result.error);
  return { key: result.objectKey, uploaded: result.objectKey };
}
