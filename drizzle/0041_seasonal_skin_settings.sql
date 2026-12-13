CREATE TABLE "seasonal_skin_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"skin_id" text,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"updated_by_admin_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seasonal_skin_settings_singleton" CHECK ("seasonal_skin_settings"."id" = 1),
	CONSTRAINT "seasonal_skin_settings_period" CHECK ("seasonal_skin_settings"."ends_at" > "seasonal_skin_settings"."starts_at"),
	CONSTRAINT "seasonal_skin_settings_selection" CHECK (not "seasonal_skin_settings"."enabled" or "seasonal_skin_settings"."skin_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "seasonal_skin_settings" ADD CONSTRAINT "seasonal_skin_settings_updated_by_admin_id_admin_users_id_fk" FOREIGN KEY ("updated_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;