"use server";

import { getFeedMediaTiles, getFeedPage } from "@/db/queries/feed";
import { getEnabledMediaTypeCodes } from "@/db/queries/media-types";
import { getCurrentAuthor } from "@/lib/auth/author-auth";
import { encodeFeedCursor, parseFeedCursor } from "@/lib/feed/model";
import { FeedEventCard } from "./event-card";

export async function loadFeedGroup(anchorValue: string, beforeValue: string, horizontalScroll: boolean) {
  const anchor = parseFeedCursor(anchorValue);
  const before = parseFeedCursor(beforeValue);
  if (!anchor || !before || ![1, 6].includes(anchor.kind) || before.kind !== anchor.kind || typeof horizontalScroll !== "boolean") {
    throw new Error("Некорректная группа ленты");
  }
  const author = await getCurrentAuthor();
  const mediaTypeCodes = await getEnabledMediaTypeCodes(author?.id);
  const page = await getFeedPage({ groupMedia: true, groupPage: { anchor, before }, authorId: author?.id, mediaTypeCodes });
  const members = page.items[0]?.groupedMedia?.slice(1) ?? [];
  const tiles = await getFeedMediaTiles(members, author?.id);
  const tileById = new Map(tiles.map(tile => [tile.mediaItemId, tile]));
  return {
    slides: members.map(member => <FeedEventCard key={member.key} item={member} tile={member.mediaItemId ? tileById.get(member.mediaItemId) : undefined}
      currentAuthorId={author?.id} ratingAuthor={author ? { name: author.name, code: author.code } : null} horizontalScroll={horizontalScroll} hideAction />),
    before: members.length ? encodeFeedCursor(members.at(-1)!.cursor) : null,
  };
}
