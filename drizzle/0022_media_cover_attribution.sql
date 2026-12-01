ALTER TABLE "media_items" ADD COLUMN "cover_attribution" jsonb;
--> statement-breakpoint
UPDATE "provider_settings" SET "cover_search_enabled" = true WHERE "media_type" = 'music' AND "provider_code" = 'musicbrainz';
