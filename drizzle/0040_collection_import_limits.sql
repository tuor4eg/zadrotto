ALTER TABLE "collection_import_settings" ADD COLUMN "min_interval_minutes" integer DEFAULT 30 NOT NULL;
--> statement-breakpoint
ALTER TABLE "collection_import_settings" ADD CONSTRAINT "collection_import_settings_interval_check" CHECK ("min_interval_minutes" between 1 and 10080);
--> statement-breakpoint
ALTER TABLE "collection_import_settings" ADD COLUMN "max_starts_per_day" integer DEFAULT 5 NOT NULL;
--> statement-breakpoint
ALTER TABLE "collection_import_settings" ADD CONSTRAINT "collection_import_settings_daily_check" CHECK ("max_starts_per_day" between 1 and 1000);
--> statement-breakpoint
ALTER TABLE "collection_import_settings" ADD COLUMN "max_concurrent_imports" integer DEFAULT 2 NOT NULL;
--> statement-breakpoint
ALTER TABLE "collection_import_settings" ADD CONSTRAINT "collection_import_settings_concurrent_check" CHECK ("max_concurrent_imports" between 1 and 20);
--> statement-breakpoint
ALTER TABLE "collection_import_settings" ADD COLUMN "max_queued_imports" integer DEFAULT 20 NOT NULL;
--> statement-breakpoint
ALTER TABLE "collection_import_settings" ADD CONSTRAINT "collection_import_settings_queued_check" CHECK ("max_queued_imports" between 1 and 1000);
--> statement-breakpoint
CREATE TABLE "collection_import_attempts" (
  "id" uuid PRIMARY KEY NOT NULL,
  "author_id" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "pending_until" timestamp with time zone,
  CONSTRAINT "collection_import_attempts_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "collection_import_attempts_author_created_idx" ON "collection_import_attempts" USING btree ("author_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "collection_import_attempts_created_idx" ON "collection_import_attempts" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "collection_import_attempts_pending_idx" ON "collection_import_attempts" USING btree ("pending_until") WHERE "collection_import_attempts"."pending_until" is not null;
--> statement-breakpoint
CREATE INDEX "job_runs_collection_import_queued_idx" ON "job_runs" USING btree ("id") WHERE "job_runs"."type" = 'collection-import.kinopoisk' and "job_runs"."status" = 'queued';
