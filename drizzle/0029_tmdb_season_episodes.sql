CREATE INDEX title_parts_tmdb_episode_pending_idx ON title_parts
  (media_item_id, (coalesce(facts->'episodesError'->>'nextRetryAt','')), number, id)
  WHERE type='season' AND source_provider='tmdb' AND number>0 AND jsonb_typeof(facts->'episodes') IS DISTINCT FROM 'array';
--> statement-breakpoint
CREATE INDEX title_parts_tmdb_episode_refresh_idx ON title_parts
  (media_item_id, (coalesce(facts->>'episodesLoadedAt','')), number, id)
  WHERE type='season' AND source_provider='tmdb' AND number>0;
--> statement-breakpoint
CREATE INDEX media_item_metadata_tmdb_episode_turn_idx ON media_item_metadata
  ((coalesce(facts->>'tmdbSeasonEpisodesLastAttemptAt','')), media_item_id)
  WHERE source_provider='tmdb';
--> statement-breakpoint
CREATE UNIQUE INDEX job_runs_tmdb_season_episodes_active_unique ON job_runs(job_id)
  WHERE type='media.tmdb-season-episodes' AND job_id IS NOT NULL AND status IN ('queued','running');
--> statement-breakpoint
INSERT INTO jobs(code,type,payload,cron_expression,next_run_at,enabled,max_attempts,timeout_seconds,retry_base_seconds,retry_max_seconds)
VALUES ('tmdb-season-episodes','media.tmdb-season-episodes','{"limit":25,"maxSeasons":100,"maxRuntimeSeconds":120}'::jsonb,'*/5 * * * *',
  to_timestamp((floor(extract(epoch from now())/300)+1)*300),true,3,300,60,3600)
ON CONFLICT(code) DO NOTHING;
