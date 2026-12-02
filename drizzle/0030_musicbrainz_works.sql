CREATE TABLE "musicbrainz_work_releases" (
  "media_item_id" integer NOT NULL REFERENCES "media_items" ("id") ON DELETE CASCADE,
  "release_group_mbid" uuid NOT NULL,
  "excluded" boolean NOT NULL DEFAULT false,
  PRIMARY KEY ("media_item_id", "release_group_mbid")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "musicbrainz_work_releases_confirmed_mbid_idx"
  ON "musicbrainz_work_releases" ("release_group_mbid") WHERE NOT "excluded";
