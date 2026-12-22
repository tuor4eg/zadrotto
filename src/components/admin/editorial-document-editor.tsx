"use client";

/* eslint-disable react-hooks/refs -- dnd-kit exposes imperative refs and transform state through useSortable. */

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  FileText,
  GripVertical,
  Heading2,
  Images,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form";
import { ImageWithFallback } from "@/components/ui/image-with-fallback";
import type { AdminMediaBrowserItem } from "@/lib/admin/media-browser";
import { cn } from "@/lib/common/utils";
import { formatRatingsCount, formatScore } from "@/lib/ratings/score";

export type EditorialDocumentMediaBlock = {
  clientId: string;
  editorialComment: string;
  item: AdminMediaBrowserItem;
  type: "media";
};

export type EditorialDocumentHeadingBlock = {
  clientId: string;
  content: string;
  type: "heading";
};

export type EditorialDocumentTextBlock = {
  clientId: string;
  content: string;
  type: "text";
};

export type EditorialDocumentEntryGroupBlock = {
  clientId: string;
  title: string;
  description: string;
  items: AdminMediaBrowserItem[];
  type: "entry_group";
};

export type EditorialDocumentBlock =
  | EditorialDocumentMediaBlock
  | EditorialDocumentEntryGroupBlock
  | EditorialDocumentHeadingBlock
  | EditorialDocumentTextBlock;

export type EditorialDocumentEditorProps = {
  commentLabel?: string;
  insertLabel?: string;
  blocks: EditorialDocumentBlock[];
  onChange: (blocks: EditorialDocumentBlock[]) => void;
  onRequestMediaInsert: (index: number) => void;
  onRequestGroupMediaInsert: (clientId: string) => void;
};

type SortableBlockProps = {
  commentLabel: string;
  block: EditorialDocumentBlock;
  index: number;
  onChange: (block: EditorialDocumentBlock) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
  totalCount: number;
  onRequestGroupMediaInsert: (clientId: string) => void;
};

function createClientId(type: "heading" | "text" | "entry_group") {
  return `${type}-${crypto.randomUUID()}`;
}

function BlockControls({
  block,
  index,
  onMove,
  onRemove,
  sortable,
  totalCount,
}: Pick<SortableBlockProps, "block" | "index" | "onMove" | "onRemove" | "totalCount"> & {
  sortable: ReturnType<typeof useSortable>;
}) {
  const blockLabel = block.type === "media"
    ? `запись «${block.item.title}»`
    : block.type === "entry_group"
      ? "набор записей"
      : block.type === "heading"
      ? "заголовок"
      : "текст";

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
      <Button
        aria-label={`Перетащить ${blockLabel}`}
        className="cursor-grab touch-none active:cursor-grabbing"
        size="icon"
        type="button"
        variant="ghost"
        {...sortable.attributes}
        {...sortable.listeners}
      >
        <GripVertical />
      </Button>
      <Button
        aria-label={`Переместить ${blockLabel} выше`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
        size="icon"
        type="button"
        variant="outline"
      >
        <ArrowUp />
      </Button>
      <Button
        aria-label={`Переместить ${blockLabel} ниже`}
        disabled={index === totalCount - 1}
        onClick={() => onMove(1)}
        size="icon"
        type="button"
        variant="outline"
      >
        <ArrowDown />
      </Button>
      <Button
        aria-label={`Удалить ${blockLabel}`}
        onClick={onRemove}
        size="icon"
        type="button"
        variant="destructive"
      >
        <Trash2 />
      </Button>
    </div>
  );
}

function MediaBlockEditor({
  commentLabel,
  block,
  onChange,
}: {
  commentLabel: string;
  block: EditorialDocumentMediaBlock;
  onChange: (block: EditorialDocumentMediaBlock) => void;
}) {
  const coverUrl = block.item.coverThumbUrl ?? block.item.coverUrl ?? undefined;

  return (
    <div className="grid min-w-0 gap-4 sm:grid-cols-[5rem_minmax(0,1fr)]">
      <ImageWithFallback
        alt={`Обложка: ${block.item.title}`}
        className="h-28 w-20 rounded border border-stone-200 bg-stone-100 object-cover shadow-sm"
        fallback={
          <span
            aria-label={`Обложка не добавлена: ${block.item.title}`}
            className="grid h-28 w-20 place-items-center rounded border border-dashed border-stone-300 bg-stone-50 text-[10px] uppercase text-stone-400"
          >
            нет
          </span>
        }
        loading="lazy"
        src={coverUrl}
      />

      <div className="min-w-0">
        <div className="break-words font-medium text-stone-950">{block.item.title}</div>
        {block.item.originalTitle && block.item.originalTitle !== block.item.title ? (
          <div className="mt-1 truncate text-xs text-stone-500">{block.item.originalTitle}</div>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge variant="outline">{block.item.mediaTypeLabel}</Badge>
          {block.item.releaseYear ? <Badge variant="outline">{block.item.releaseYear}</Badge> : null}
          <Badge variant="outline">Средняя: {formatScore(block.item.averageScore)}</Badge>
          <Badge variant="outline">{formatRatingsCount(block.item.ratingsCount)}</Badge>
        </div>

        <div className="mt-4 grid gap-2">
          <Label htmlFor={`editorial-comment-${block.clientId}`}>{commentLabel}</Label>
          <AutoResizeTextarea
            id={`editorial-comment-${block.clientId}`}
            maxLength={1000}
            onChange={(event) => onChange({
              ...block,
              editorialComment: event.currentTarget.value,
            })}
            placeholder="Необязательный комментарий к этой записи"
            value={block.editorialComment}
          />
          <span className="text-right text-xs tabular-nums text-stone-400">
            {block.editorialComment.length}/1000
          </span>
        </div>
      </div>
    </div>
  );
}

function EntryGroupEditor({ block, onChange, onRequestMediaInsert }: {
  block: EditorialDocumentEntryGroupBlock;
  onChange: (block: EditorialDocumentEntryGroupBlock) => void;
  onRequestMediaInsert: () => void;
}) {
  return <div className="grid min-w-0 gap-4">
    <div className="grid gap-2">
      <Label htmlFor={`editorial-group-title-${block.clientId}`}>Заголовок набора</Label>
      <Input data-editorial-block-input={block.clientId} id={`editorial-group-title-${block.clientId}`} maxLength={200} placeholder="Необязательный заголовок" value={block.title} onChange={(event) => onChange({ ...block, title: event.currentTarget.value })} />
      <span className="text-right text-xs tabular-nums text-stone-400">{block.title.length}/200</span>
    </div>
    <div className="grid gap-2">
      <Label htmlFor={`editorial-group-description-${block.clientId}`}>Описание набора</Label>
      <AutoResizeTextarea id={`editorial-group-description-${block.clientId}`} maxLength={5000} placeholder="Необязательное описание" value={block.description} onChange={(event) => onChange({ ...block, description: event.currentTarget.value })} />
      <span className="text-right text-xs tabular-nums text-stone-400">{block.description.length}/5000</span>
    </div>
    <ol className="grid gap-2">
      {block.items.map((item, index) => <li key={item.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded border border-stone-200 p-3">
        <div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{index + 1}. {item.title}</p><p className="text-xs text-stone-500">{item.mediaTypeLabel}{item.releaseYear ? ` · ${item.releaseYear}` : ""}</p></div>
        <div className="flex gap-1">
          <Button aria-label={`Переместить запись «${item.title}» выше в наборе`} disabled={index === 0} size="icon" type="button" variant="outline" onClick={() => onChange({ ...block, items: arrayMove(block.items, index, index - 1) })}><ArrowUp /></Button>
          <Button aria-label={`Переместить запись «${item.title}» ниже в наборе`} disabled={index === block.items.length - 1} size="icon" type="button" variant="outline" onClick={() => onChange({ ...block, items: arrayMove(block.items, index, index + 1) })}><ArrowDown /></Button>
          <Button aria-label={`Удалить запись «${item.title}» из набора`} size="icon" type="button" variant="destructive" onClick={() => onChange({ ...block, items: block.items.filter((current) => current.id !== item.id) })}><Trash2 /></Button>
        </div>
      </li>)}
    </ol>
    {block.items.length === 0 ? <p className="text-sm text-amber-700">Добавьте хотя бы одну запись в набор.</p> : null}
    <div><Button type="button" variant="outline" onClick={onRequestMediaInsert}><Images />Добавить записи</Button></div>
  </div>;
}

function SortableBlock({
  commentLabel,
  block,
  index,
  onChange,
  onMove,
  onRemove,
  totalCount,
  onRequestGroupMediaInsert,
}: SortableBlockProps) {
  const sortable = useSortable({ id: block.clientId });
  const style = {
    transform: CSS.Transform.toString(sortable.transform),
    transition: sortable.transition,
  };
  const empty = block.type === "entry_group"
    ? block.items.length === 0
    : block.type !== "media" && block.content.trim().length === 0;

  return (
    <article
      ref={sortable.setNodeRef}
      className={cn(
        "relative rounded-lg border bg-white p-4 shadow-sm",
        empty ? "border-amber-300 bg-amber-50/30" : "border-stone-200",
        sortable.isDragging && "z-20 opacity-70 shadow-lg",
      )}
      style={style}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <Badge variant={empty ? "warning" : "outline"}>
          {block.type === "media" ? "Запись" : block.type === "entry_group" ? "Набор записей" : block.type === "heading" ? "Заголовок" : "Текст"}
        </Badge>
        <BlockControls
          block={block}
          index={index}
          onMove={onMove}
          onRemove={onRemove}
          sortable={sortable}
          totalCount={totalCount}
        />
      </div>

      {block.type === "media" ? (
        <MediaBlockEditor commentLabel={commentLabel} block={block} onChange={onChange} />
      ) : block.type === "entry_group" ? (
        <EntryGroupEditor block={block} onChange={onChange} onRequestMediaInsert={() => onRequestGroupMediaInsert(block.clientId)} />
      ) : block.type === "heading" ? (
        <div className="grid gap-2">
          <Label htmlFor={`editorial-heading-${block.clientId}`}>Заголовок раздела</Label>
          <Input
            className={empty ? "border-amber-400 bg-amber-50/40" : undefined}
            data-editorial-block-input={block.clientId}
            id={`editorial-heading-${block.clientId}`}
            maxLength={200}
            onChange={(event) => onChange({ ...block, content: event.currentTarget.value })}
            placeholder="Введите заголовок"
            value={block.content}
          />
          <span className="text-right text-xs tabular-nums text-stone-400">
            {block.content.length}/200
          </span>
        </div>
      ) : (
        <div className="grid gap-2">
          <Label htmlFor={`editorial-text-${block.clientId}`}>Текстовый блок</Label>
          <AutoResizeTextarea
            className={empty ? "border-amber-400 bg-amber-50/40" : undefined}
            data-editorial-block-input={block.clientId}
            id={`editorial-text-${block.clientId}`}
            maxLength={5000}
            onChange={(event) => onChange({ ...block, content: event.currentTarget.value })}
            placeholder="Введите текст"
            value={block.content}
          />
          <span className="text-right text-xs tabular-nums text-stone-400">
            {block.content.length}/5000
          </span>
        </div>
      )}
    </article>
  );
}

function InsertBlockControl({
  index,
  insertLabel,
  onInsertContent,
  onRequestMediaInsert,
  open,
  setOpen,
}: {
  index: number;
  insertLabel?: string;
  onInsertContent: (index: number, type: "heading" | "text" | "entry_group") => void;
  onRequestMediaInsert: (index: number) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const [openAbove, setOpenAbove] = useState(false);

  function toggleMenu() {
    if (!open) {
      const triggerBounds = triggerRef.current?.getBoundingClientRect();
      const menuHeight = 208;

      setOpenAbove(Boolean(
        triggerBounds
        && window.innerHeight - triggerBounds.bottom < menuHeight
        && triggerBounds.top > menuHeight,
      ));
    }
    setOpen(!open);
  }

  return (
    <div ref={triggerRef} className={cn("relative flex items-center justify-center", insertLabel ? "py-2" : "h-8")} data-insert-index={index}>
      <span aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-dashed border-stone-300" />
      <Button
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${insertLabel ?? "Добавить блок"} в позицию ${index + 1}`}
        className={cn("relative z-10", !insertLabel && "size-7 rounded-full bg-white")}
        onClick={toggleMenu}
        size={insertLabel ? "default" : "icon"}
        type="button"
        variant={insertLabel ? "default" : "outline"}
      >
        <Plus aria-hidden="true" />
        {insertLabel}
      </Button>

      {open ? (
        <div
          className={cn(
            "absolute left-1/2 z-30 grid min-w-52 -translate-x-1/2 gap-1 rounded-md border border-stone-200 bg-white p-1 shadow-lg",
            openAbove ? "bottom-full mb-1" : "top-full mt-1",
          )}
          role="menu"
        >
          <button
            className="flex items-center gap-2 rounded px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-100 hover:text-stone-950"
            onClick={() => {
              setOpen(false);
              onRequestMediaInsert(index);
            }}
            role="menuitem"
            type="button"
          >
            <Images className="size-4" />
            Добавить записи
          </button>
          <button className="flex items-center gap-2 rounded px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-100 hover:text-stone-950" onClick={() => { setOpen(false); onInsertContent(index, "entry_group"); }} role="menuitem" type="button"><Images className="size-4" />Набор записей</button>
          <button
            className="flex items-center gap-2 rounded px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-100 hover:text-stone-950"
            onClick={() => {
              setOpen(false);
              onInsertContent(index, "heading");
            }}
            role="menuitem"
            type="button"
          >
            <Heading2 className="size-4" />
            Добавить заголовок
          </button>
          <button
            className="flex items-center gap-2 rounded px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-100 hover:text-stone-950"
            onClick={() => {
              setOpen(false);
              onInsertContent(index, "text");
            }}
            role="menuitem"
            type="button"
          >
            <FileText className="size-4" />
            Добавить текст
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function EditorialDocumentEditor({
  commentLabel = "Редакционный комментарий",
  blocks,
  insertLabel,
  onChange,
  onRequestMediaInsert,
  onRequestGroupMediaInsert,
}: EditorialDocumentEditorProps) {
  const dndId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [openInsertIndex, setOpenInsertIndex] = useState<number | null>(null);

  useEffect(() => {
    if (openInsertIndex === null) return;

    const control = rootRef.current?.querySelector(`[data-insert-index="${openInsertIndex}"]`);
    const button = control?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
    const menu = control?.querySelector('[role="menu"]');

    function handlePointerDown(event: PointerEvent) {
      const path = event.composedPath();
      if ((button && path.includes(button)) || (menu && path.includes(menu))) return;
      setOpenInsertIndex(null);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpenInsertIndex(null);
      button?.focus();
    }

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openInsertIndex]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent) {
    setOpenInsertIndex(null);

    if (!event.over || event.active.id === event.over.id) {
      return;
    }

    const fromIndex = blocks.findIndex((block) => block.clientId === event.active.id);
    const toIndex = blocks.findIndex((block) => block.clientId === event.over?.id);

    if (fromIndex < 0 || toIndex < 0) {
      return;
    }

    onChange(arrayMove(blocks, fromIndex, toIndex));
  }

  function insertContentBlock(index: number, type: "heading" | "text" | "entry_group") {
    const clientId = createClientId(type);
    const block: EditorialDocumentBlock = type === "entry_group"
      ? { clientId, type, title: "", description: "", items: [] }
      : { clientId, content: "", type };

    onChange([...blocks.slice(0, index), block, ...blocks.slice(index)]);
    window.requestAnimationFrame(() => {
      rootRef.current
        ?.querySelector<HTMLElement>(`[data-editorial-block-input="${clientId}"]`)
        ?.focus();
    });
  }

  return (
    <div ref={rootRef} className="grid gap-1">
      <DndContext
        id={dndId}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        sensors={sensors}
      >
        <SortableContext
          items={blocks.map((block) => block.clientId)}
          strategy={verticalListSortingStrategy}
        >
          <InsertBlockControl
            insertLabel={insertLabel}
            index={0}
            onInsertContent={insertContentBlock}
            onRequestMediaInsert={onRequestMediaInsert}
            open={openInsertIndex === 0}
            setOpen={(open) => setOpenInsertIndex(open ? 0 : null)}
          />

          {blocks.map((block, index) => (
            <div key={block.clientId}>
              <SortableBlock
                commentLabel={commentLabel}
                block={block}
                index={index}
                onChange={(nextBlock) => onChange(
                  blocks.map((currentBlock) =>
                    currentBlock.clientId === block.clientId ? nextBlock : currentBlock,
                  ),
                )}
                onMove={(offset) => onChange(arrayMove(blocks, index, index + offset))}
                onRemove={() => onChange(
                  blocks.filter((currentBlock) => currentBlock.clientId !== block.clientId),
                )}
                onRequestGroupMediaInsert={onRequestGroupMediaInsert}
                totalCount={blocks.length}
              />
              <InsertBlockControl
                insertLabel={insertLabel}
                index={index + 1}
                onInsertContent={insertContentBlock}
                onRequestMediaInsert={onRequestMediaInsert}
                open={openInsertIndex === index + 1}
                setOpen={(open) => setOpenInsertIndex(open ? index + 1 : null)}
              />
            </div>
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}
