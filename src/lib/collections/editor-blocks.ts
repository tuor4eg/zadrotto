import type { HydratedEditorialCollectionBlock } from "@/db/queries/editorial-collections";
import { getMediaTypeLabel, type MediaTypeOption } from "@/lib/media/types";

export function getCollectionEditorBlocks(blocks: HydratedEditorialCollectionBlock[], mediaTypes: readonly MediaTypeOption[]) {
  return blocks.map((block) => block.type === "media" ? ({
    clientId: `block-${block.id}`,
    type: "media" as const,
    item: {
      ...block.item,
      mediaTypeLabel: getMediaTypeLabel(block.item.mediaType, mediaTypes),
      mediaCarrierName: null,
      franchises: [],
    },
    editorialComment: block.editorialComment ?? "",
  }) : block.type === "entry_group" ? ({
    clientId: `block-${block.id}`,
    type: "entry_group" as const,
    title: block.title ?? "",
    description: block.description ?? "",
    items: block.items.map(({ item }) => ({
      ...item,
      mediaTypeLabel: getMediaTypeLabel(item.mediaType, mediaTypes),
      mediaCarrierName: null,
      franchises: [],
    })),
  }) : ({
    clientId: `block-${block.id}`,
    type: block.type,
    content: block.content,
  }));
}
