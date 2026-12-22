ALTER TABLE author_access_profiles
  ADD COLUMN can_publish_collections_without_review boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE author_access_profiles
SET can_publish_collections_without_review = true
WHERE code IN ('system', 'trusted')
   OR can_publish_media_without_review = true;
