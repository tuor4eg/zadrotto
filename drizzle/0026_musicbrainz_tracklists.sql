CREATE INDEX title_parts_musicbrainz_pending_idx ON title_parts
  (media_item_id, (coalesce(facts->'tracklistError'->>'nextRetryAt','')), id)
  WHERE type='album' AND source_provider='musicbrainz' AND jsonb_typeof(facts->'tracklist') IS DISTINCT FROM 'array';
--> statement-breakpoint
CREATE INDEX title_parts_musicbrainz_release_idx ON title_parts
  ((lower(facts->>'releaseMbid')), media_item_id, id)
  WHERE type='album' AND source_provider='musicbrainz';
--> statement-breakpoint
CREATE INDEX media_item_metadata_musicbrainz_tracklist_turn_idx ON media_item_metadata
  ((coalesce(facts->>'musicbrainzTracklistLastAttemptAt','')), media_item_id)
  WHERE source_provider='musicbrainz';
--> statement-breakpoint
INSERT INTO jobs(code,type,payload,cron_expression,next_run_at,enabled,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds)
VALUES ('musicbrainz-tracklists','media.musicbrainz-tracklists','{"limit":25}'::jsonb,'*/5 * * * *',
  to_timestamp((floor(extract(epoch from now())/300)+1)*300),true,3,300,60,3600)
ON CONFLICT(code) DO NOTHING;
