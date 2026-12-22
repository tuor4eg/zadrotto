ALTER TABLE editorial_collections
  ADD COLUMN author_id integer REFERENCES authors(id) ON DELETE RESTRICT,
  ADD COLUMN review_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN review_reason text,
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT collections_workflow_check CHECK (
    version > 0 AND review_status IN ('draft','pending','rejected','approved')
    AND (author_id IS NULL OR (publication_status = 'published') = (review_status = 'approved'))
  );
--> statement-breakpoint
CREATE INDEX collections_author_created_idx ON editorial_collections(author_id, created_at DESC, id DESC);
--> statement-breakpoint
CREATE INDEX collections_queue_idx ON editorial_collections(review_status, updated_at, id);
--> statement-breakpoint
CREATE INDEX collections_cover_idx ON editorial_collections(cover_object_key);
--> statement-breakpoint
CREATE INDEX "collections_title_search_idx" ON "editorial_collections" USING gin (replace(lower(regexp_replace(btrim(coalesce("title", '')), '\s+', ' ', 'g')), 'ё', 'е') gin_trgm_ops);
