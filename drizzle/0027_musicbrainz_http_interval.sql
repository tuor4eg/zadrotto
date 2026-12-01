ALTER TABLE provider_rate_limits ADD COLUMN http_interval_seconds integer NOT NULL DEFAULT 10;
--> statement-breakpoint
ALTER TABLE provider_rate_limits ADD CONSTRAINT provider_rate_limits_http_interval_seconds_check CHECK (http_interval_seconds BETWEEN 2 AND 3600);
