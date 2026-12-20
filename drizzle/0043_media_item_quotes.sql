CREATE TABLE "media_item_quotes" (
	"id" serial PRIMARY KEY NOT NULL,
	"media_item_id" integer NOT NULL,
	"text" text NOT NULL,
	"attribution" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_item_quotes_text_check" CHECK (btrim("media_item_quotes"."text") <> '')
);
--> statement-breakpoint
ALTER TABLE "media_item_quotes" ADD CONSTRAINT "media_item_quotes_media_item_id_media_items_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_item_quotes_item_id_idx" ON "media_item_quotes" USING btree ("media_item_id","id");