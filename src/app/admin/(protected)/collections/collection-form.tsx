"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";

import { CoverPreview } from "@/app/author/(protected)/media/cover-preview";
import { MediaBrowserDialog } from "@/components/admin/media-browser-dialog";
import { EditorialDocumentEditor, type EditorialDocumentBlock } from "@/components/admin/editorial-document-editor";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/form";
import type { AdminMediaBrowserSeriesOption } from "@/lib/admin/media-browser";
import { cn } from "@/lib/common/utils";
import type { EditorialDocumentLimits } from "@/lib/editorial-documents/model";
import type { MediaTypeOption } from "@/lib/media/types";
import type { CollectionFormState } from "./actions";
import { AdminToasts } from "../admin-toasts";

export function CollectionForm({ action, initial, mediaTypes, series, limits, archive = false, canPublishWithoutReview = false, reviewStatus = "draft" }: {
  action: (state: CollectionFormState, form: FormData) => Promise<CollectionFormState>;
  archive?: boolean;
  canPublishWithoutReview?: boolean;
  reviewStatus?: "draft" | "rejected" | "approved";
  limits: EditorialDocumentLimits;
  initial?: { id: number; title: string; description: string | null; coverUrl: string | null; blocks: EditorialDocumentBlock[] };
  mediaTypes: readonly MediaTypeOption[];
  series: readonly AdminMediaBrowserSeriesOption[];
}) {
  const [state, formAction, pending] = useActionState(action, { error: null, submissionId: 0 });
  const [blocks, setBlocks] = useState<EditorialDocumentBlock[]>(initial?.blocks ?? []);
  const [browserTarget, setBrowserTarget] = useState<{ type: "media"; index: number } | { type: "entry_group"; clientId: string } | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState(initial?.coverUrl ?? null);
  const localUrl = useRef<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);

  useEffect(() => () => { if (localUrl.current) URL.revokeObjectURL(localUrl.current); }, []);

  const serializedBlocks = blocks.map((block) => block.type === "media"
    ? { type: "media", mediaItemId: block.item.id, editorialComment: block.editorialComment }
    : block.type === "entry_group"
      ? { type: "entry_group", title: block.title.trim() || null, description: block.description.trim() || null, mediaItemIds: block.items.map((item) => item.id) }
      : { type: block.type, content: block.content });
  const hasEmptyContentBlock = blocks.some((block) => (block.type === "heading" || block.type === "text") && !block.content.trim());
  const hasEmptyGroup = blocks.some((block) => block.type === "entry_group" && block.items.length === 0);
  const selectedMediaIds = blocks.flatMap((block) => block.type === "media" ? [block.item.id] : block.type === "entry_group" ? block.items.map((item) => item.id) : []);
  const isExisting = Boolean(initial);
  const canSaveDraft = !archive || !isExisting || reviewStatus === "draft";
  const publishLabel = canPublishWithoutReview
    ? isExisting ? "Опубликовать изменения" : "Опубликовать"
    : isExisting ? "Отправить на повторную проверку" : "Отправить на проверку";
  const actionsDisabled = pending || hasEmptyContentBlock || hasEmptyGroup;

  function changeBlocks(nextBlocks: EditorialDocumentBlock[]) {
    if (nextBlocks.length > limits.maxBlocks && nextBlocks.length > blocks.length) {
      setEditorError(`В подборке может быть не больше ${limits.maxBlocks} блоков.`);
      return;
    }
    setEditorError(null);
    setBlocks(nextBlocks);
  }

  return <form action={formAction} onReset={archive ? (event) => event.preventDefault() : undefined} className={cn("min-w-0", archive ? "mt-5 flex flex-1 flex-col gap-4" : "grid gap-6")}>
    {initial ? <input type="hidden" name="collectionId" value={initial.id} /> : null}
    <input type="hidden" name="removeImage" value={removeImage ? "1" : "0"} />
    <input type="hidden" name="blocks" value={JSON.stringify(serializedBlocks)} />
    <AdminToasts messages={state.error ? [{ id: `save-error-${state.submissionId}`, tone: "error", text: state.error }] : []} />
    <section className={cn("grid min-w-0 gap-4", !archive && "rounded-md border bg-white p-5")}>
      <div className="grid gap-2">
        <Label htmlFor="collection-title">Название</Label>
        <Input id="collection-title" name="title" required maxLength={200} defaultValue={initial?.title ?? ""} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="collection-description">Описание</Label>
        <Textarea id="collection-description" name="description" maxLength={10000} defaultValue={initial?.description ?? ""} className={archive ? undefined : "min-h-36"} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="collection-cover">Обложка</Label>
        {previewUrl ? <CoverPreview src={previewUrl} alt="Обложка подборки" buttonClassName="block w-fit rounded-md border border-stone-200 bg-white p-1 text-left transition-colors hover:border-stone-400" thumbnailClassName="aspect-video w-48 rounded object-cover" /> : archive ? null : <span className="grid aspect-video w-48 place-items-center rounded border border-dashed border-stone-300 bg-stone-100 px-2 text-center text-xs font-normal text-stone-500">Без обложки</span>}
        <div className="flex flex-wrap gap-2"><label className={cn(buttonVariants({ size: "sm", variant: archive ? "outline" : "default" }), "cursor-pointer focus-within:ring-2")}><ImagePlus />Выбрать файл<input id="collection-cover" className="sr-only" type="file" name="imageFile" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (!file) return; if (localUrl.current) URL.revokeObjectURL(localUrl.current); localUrl.current = URL.createObjectURL(file); setPreviewUrl(localUrl.current); setRemoveImage(false); }} /></label>
          {previewUrl ? <Button type="button" size="sm" variant="outline" onClick={() => { setPreviewUrl(null); setRemoveImage(true); }}><Trash2 />Убрать</Button> : null}</div>
        <p className="text-xs text-stone-500">JPG, PNG или WebP до 5 МБ. Изображение будет обрезано до 16:9.</p>
      </div>
    </section>
    <section className={cn("grid min-w-0", archive ? "gap-2" : "gap-3")}>
      <h2 className={archive ? "text-sm font-medium leading-none text-stone-700" : "text-xl font-semibold"}>Содержимое</h2>
      <p className={archive ? "text-xs leading-5 text-stone-500" : "text-sm text-stone-500"}>
        Нажмите «{archive ? "Новый блок" : "+"}», чтобы добавить запись, набор, заголовок или текст. До {limits.maxBlocks} блоков и {limits.maxEntries} записей, включая записи в наборах.
      </p>
      {editorError ? <p role="alert" className="text-sm text-red-800">{editorError}</p> : null}
      <EditorialDocumentEditor
        commentLabel={archive ? "Комментарий" : undefined}
        insertLabel={archive ? "Новый блок" : undefined}
        blocks={blocks}
        onChange={changeBlocks}
        onRequestMediaInsert={(index) => setBrowserTarget({ type: "media", index })}
        onRequestGroupMediaInsert={(clientId) => setBrowserTarget({ type: "entry_group", clientId })}
      />
    </section>
    {browserTarget && (
      <MediaBrowserDialog
        title={browserTarget.type === "entry_group" ? "Добавить записи в набор" : "Добавить записи"}
        variant={archive ? "archive" : "admin"}
        endpoint={archive ? "/api/tier-lists/media-browser" : undefined}
        excludedIds={selectedMediaIds}
        maxSelection={Math.max(0, Math.min(
          limits.maxEntries - selectedMediaIds.length,
          browserTarget.type === "media" ? limits.maxBlocks - blocks.length : Infinity,
        ))}
        mediaTypes={mediaTypes}
        series={series}
        onClose={() => setBrowserTarget(null)}
        onConfirm={(selected) => {
          if (browserTarget.type === "entry_group") {
            const targetId = browserTarget.clientId;
            setBlocks((current) => current.map((block) =>
              block.type === "entry_group" && block.clientId === targetId
                ? { ...block, items: [...block.items, ...selected] }
                : block,
            ));
          } else {
            const insertIndex = browserTarget.index;
            const inserted: EditorialDocumentBlock[] = selected.map((item) => ({
              clientId: `media-${crypto.randomUUID()}`, type: "media", item, editorialComment: "",
            }));
            setBlocks((current) => [...current.slice(0, insertIndex), ...inserted, ...current.slice(insertIndex)]);
          }
          setBrowserTarget(null);
        }}
      />
    )}
    <div className={archive ? "mt-auto flex flex-wrap items-center justify-end gap-2" : undefined}>
      {hasEmptyContentBlock && <p className="text-sm text-amber-700">Заполните пустые заголовки и текстовые блоки.</p>}
      {hasEmptyGroup && <p className="text-sm text-amber-700">Добавьте хотя бы одну запись в каждый набор.</p>}
      {canSaveDraft ? <Button variant={archive ? "outline" : "default"} disabled={actionsDisabled} type="submit" name="intent" value="draft">
        {pending ? "Сохраняем…" : archive ? "Сохранить черновик" : "Сохранить подборку"}
      </Button> : null}
      {archive ? <Button variant="positive" disabled={actionsDisabled} type="submit" name="intent" value="publish">
        {publishLabel}
      </Button> : null}
    </div>
  </form>;
}
