DROP INDEX "media_item_tags_created_at_idx";--> statement-breakpoint
DROP INDEX "media_item_tags_author_idx";--> statement-breakpoint
CREATE INDEX "media_item_tags_author_idx" ON "media_item_tags" USING btree ("author_id","created_at");