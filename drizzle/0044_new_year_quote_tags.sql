CREATE TABLE "new_year_quote_tags" (
	"tag_id" integer PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "new_year_quote_tags" ADD CONSTRAINT "new_year_quote_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;