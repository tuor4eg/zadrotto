ALTER TABLE "media_items" ADD COLUMN "cover_image_type" text DEFAULT 'cover' NOT NULL;
--> statement-breakpoint
ALTER TABLE "media_items" ADD CONSTRAINT "media_items_cover_image_type_check" CHECK ("cover_image_type" IN ('cover', 'logo', 'photo'));
--> statement-breakpoint
-- Historical Fanart categories identify the image type; other assets retain cover.
UPDATE "media_items"
SET "cover_image_type" = CASE
  WHEN "cover_source_external_id" ~ ':(hdmusiclogo|musiclogo):[0-9]+$' THEN 'logo'
  ELSE 'photo'
END
WHERE "media_type" = 'music'
  AND "cover_source_provider" = 'fanart-tv'
  AND "cover_source_external_id" ~ '^music:[0-9a-fA-F-]{36}:(hdmusiclogo|musiclogo|artistthumb):[0-9]+$';
