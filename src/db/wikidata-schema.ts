import { sql } from "drizzle-orm";
import { check, index, pgSchema, primaryKey, text } from "drizzle-orm/pg-core";

export const wikidataSchema = pgSchema("wikidata");

export const wikidataExternalIds = wikidataSchema.table("external_ids", {
  wikidataId: text("wikidata_id").notNull(),
  namespace: text("namespace").notNull(),
  externalId: text("external_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.wikidataId, table.namespace, table.externalId] }),
  index("external_ids_wikidata_id_idx").on(table.wikidataId),
  check("external_ids_namespace_check", sql`${table.namespace} in ('kinopoisk', 'tmdb:movie', 'tmdb:tv', 'imdb')`),
]);
