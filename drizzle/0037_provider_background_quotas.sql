ALTER TABLE "collection_import_entries" ADD COLUMN "tmdb_checkpoint" jsonb;--> statement-breakpoint
ALTER TABLE "provider_rate_limits" ADD COLUMN "background_requests_per_day" integer DEFAULT 300 NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_rate_limits" ADD COLUMN "background_requests_per_second" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_rate_limits" ADD CONSTRAINT "provider_rate_limits_background_per_day_check" CHECK ("provider_rate_limits"."background_requests_per_day" between 0 and 100000);--> statement-breakpoint
ALTER TABLE "provider_rate_limits" ADD CONSTRAINT "provider_rate_limits_background_per_second_check" CHECK ("provider_rate_limits"."background_requests_per_second" between 0 and 1000);