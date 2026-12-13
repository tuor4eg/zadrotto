ALTER TABLE "notification_transport_routes" DROP CONSTRAINT "notification_transport_routes_code_check";--> statement-breakpoint
ALTER TABLE "notification_transport_routes" ADD CONSTRAINT "notification_transport_routes_code_check" CHECK ("notification_transport_routes"."code" in ('submission_created', 'bug_report_created', 'auto_moderation_approved', 'provider_daily_quota_exhausted'));--> statement-breakpoint
INSERT INTO "notification_transport_routes" ("code", "transport_codes")
SELECT 'provider_daily_quota_exhausted', coalesce(jsonb_agg("code") FILTER (WHERE "enabled"), '[]'::jsonb)
FROM "notification_transport_settings"
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "jobs" ("code", "type", "payload", "cron_expression", "next_run_at", "enabled", "max_attempts", "timeout_seconds")
VALUES ('provider-quota-alerts', 'provider.quota-alerts', '{}', '* * * * *', now(), true, 3, 60)
ON CONFLICT ("code") DO NOTHING;
