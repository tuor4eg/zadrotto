import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { mediaItemQuotes as quotes, mediaItems, mediaTypes, tags } from "@/db/schema";
import type { QuoteInput } from "@/lib/media/quotes";
import { publicTagMediaItemIdsSql, publicTagPairsSql } from "./tag-membership";

const fields = { id: quotes.id, text: quotes.text, attribution: quotes.attribution };

export function getMediaItemQuotes(mediaItemId: number) {
  return db.select(fields).from(quotes).where(eq(quotes.mediaItemId, mediaItemId)).orderBy(quotes.id);
}

export async function createMediaItemQuote(mediaItemId: number, input: QuoteInput) {
  const [row] = await db.insert(quotes).values({ ...input, mediaItemId }).returning(fields);
  return row;
}

function quoteWhere(mediaItemId: number, id: number) {
  return and(eq(quotes.mediaItemId, mediaItemId), eq(quotes.id, id));
}

export async function updateMediaItemQuote(mediaItemId: number, id: number, input: QuoteInput) {
  const [row] = await db.update(quotes).set(input).where(quoteWhere(mediaItemId, id)).returning(fields);
  return row ?? null;
}

export async function deleteMediaItemQuote(mediaItemId: number, id: number) {
  const [row] = await db.delete(quotes).where(quoteWhere(mediaItemId, id)).returning({ id: quotes.id });
  return row ?? null;
}

type QuoteFilter = ({ tagCode?: string; tagIds?: never } | { tagIds: number[]; tagCode?: never }) & {
  excludeCode?: string;
  seenIds?: readonly number[];
};

export async function getRandomPublicQuote({ tagCode, tagIds, excludeCode, seenIds = [] }: QuoteFilter = {}) {
  if (tagIds?.length === 0) return null;
  const tagId = sql`(select ${tags.id} from ${tags} where ${tags.code} = ${tagCode})`;
  const taggedItems = tagIds
    ? sql`select media_item_id from (${publicTagPairsSql(tagIds)}) matching_tags`
    : tagCode !== undefined ? publicTagMediaItemIdsSql(tagId) : undefined;
  // Prefer unseen quotes, then start a new round without repeating the last one.
  const preference = seenIds.length ? [sql`case
    when ${quotes.id} = ${seenIds.at(-1)} then 2
    when ${quotes.id} = any(${sql.param([...seenIds])}::int[]) then 1
    else 0 end`] : [];
  const [quote] = await db.select({
    ...fields, releaseYear: mediaItems.releaseYear,
    cover: sql<string | null>`coalesce(${mediaItems.coverThumbUrl}, ${mediaItems.coverUrl})`,
    mediaItemId: mediaItems.id, code: mediaItems.code, title: mediaItems.title,
  }).from(quotes)
    .innerJoin(mediaItems, eq(mediaItems.id, quotes.mediaItemId))
    .innerJoin(mediaTypes, eq(mediaTypes.code, mediaItems.mediaType))
    .where(and(
      excludeCode ? ne(mediaItems.code, excludeCode) : undefined,
      eq(mediaItems.publicationStatus, "published"),
      eq(mediaTypes.isPubliclyAvailable, true),
      eq(mediaTypes.isAvailableToGuests, true),
      taggedItems ? sql`${mediaItems.id} in (${taggedItems})` : undefined,
    )).orderBy(...preference, sql`random()`).limit(1);
  return quote ?? null;
}
