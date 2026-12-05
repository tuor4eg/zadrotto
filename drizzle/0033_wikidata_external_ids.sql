CREATE SCHEMA "wikidata";
--> statement-breakpoint
CREATE TABLE "wikidata"."external_ids" (
  "wikidata_id" text NOT NULL,
  "namespace" text NOT NULL,
  "external_id" text NOT NULL,
  CONSTRAINT "external_ids_wikidata_id_namespace_external_id_pk" PRIMARY KEY ("wikidata_id", "namespace", "external_id"),
  CONSTRAINT "external_ids_namespace_check" CHECK ("namespace" in ('kinopoisk', 'tmdb:movie', 'tmdb:tv', 'imdb'))
);
--> statement-breakpoint
CREATE INDEX "external_ids_wikidata_id_idx" ON "wikidata"."external_ids" USING btree ("wikidata_id");
--> statement-breakpoint
INSERT INTO jobs(code,type,payload,cron_expression,next_run_at,enabled,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds)
VALUES ('wikidata-external-ids','wikidata.refresh-external-ids','{}'::jsonb,'0 4 * * 1',now(),true,3,300,120,3600)
ON CONFLICT(code) DO NOTHING;
