ALTER TABLE "collection_import_entries" ADD COLUMN "selected_candidate" jsonb;--> statement-breakpoint
ALTER TABLE "collection_import_entries" ADD COLUMN "apply_status" text;--> statement-breakpoint
ALTER TABLE "collection_import_entries" ADD COLUMN "apply_error" text;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD COLUMN "apply_total" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD COLUMN "applied" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD COLUMN "skipped" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD COLUMN "apply_errors" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD COLUMN "apply_processed" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD COLUMN "transfer_ratings" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD COLUMN "overwrite_ratings" boolean DEFAULT false NOT NULL;