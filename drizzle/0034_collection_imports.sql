CREATE TABLE "collection_import_entries" (
	"import_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"external_id" text NOT NULL,
	"entry" jsonb NOT NULL,
	"category" text,
	"preview" jsonb,
	CONSTRAINT "collection_import_entries_import_id_position_pk" PRIMARY KEY("import_id","position")
);
--> statement-breakpoint
CREATE TABLE "collection_import_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	CONSTRAINT "collection_import_settings_singleton_check" CHECK ("collection_import_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "collection_imports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"author_id" integer NOT NULL,
	"run_id" integer NOT NULL,
	"profile_id" text NOT NULL,
	"next_page" integer DEFAULT 1 NOT NULL,
	"total" integer,
	"downloaded" integer DEFAULT 0 NOT NULL,
	"processed" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"http_requests" integer DEFAULT 0 NOT NULL,
	"tmdb_requests" integer DEFAULT 0 NOT NULL,
	"stage" text DEFAULT 'download' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_imports_run_id_unique" UNIQUE("run_id")
);
--> statement-breakpoint
ALTER TABLE "collection_import_entries" ADD CONSTRAINT "collection_import_entries_import_id_collection_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."collection_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD CONSTRAINT "collection_imports_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_imports" ADD CONSTRAINT "collection_imports_run_id_job_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."job_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collection_import_entries_external_idx" ON "collection_import_entries" USING btree ("import_id","external_id");--> statement-breakpoint
CREATE INDEX "collection_import_entries_category_idx" ON "collection_import_entries" USING btree ("import_id","category","position");--> statement-breakpoint
CREATE INDEX "collection_imports_author_created_idx" ON "collection_imports" USING btree ("author_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "job_runs_collection_import_active_author_idx" ON "job_runs" USING btree (("payload"->>'authorId')) WHERE "job_runs"."type" = 'collection-import.kinopoisk' and "job_runs"."status" in ('queued','running');
--> statement-breakpoint
INSERT INTO "collection_import_settings" ("id", "enabled") VALUES (1, false);
