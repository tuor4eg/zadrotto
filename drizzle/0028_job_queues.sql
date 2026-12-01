-- Queue metadata is nullable only for legacy terminal history. Active artifacts without reliable
-- foreground provenance move to background; their payloads/checkpoints are retained unchanged.
ALTER TABLE "job_runs" ADD COLUMN "queue" text;
--> statement-breakpoint
ALTER TABLE "job_runs" ADD COLUMN "priority" integer;
--> statement-breakpoint
UPDATE "job_runs" SET "queue" = CASE
  WHEN "type" IN ('auth.email-outbox-delivery','notifications.transport-delivery','domain-events.dispatch') THEN 'critical'
  WHEN "type" IN ('moderation.auto-check','media.creator-request-apply','media.genre-request-apply','media.platform-request-apply','media.genre-series-apply') THEN 'interactive'
  ELSE 'background' END,
  "priority" = CASE
  WHEN "type" IN ('auth.email-outbox-delivery','notifications.transport-delivery','domain-events.dispatch','moderation.auto-check','media.creator-request-apply','media.genre-request-apply','media.platform-request-apply','media.genre-series-apply','admin.export-generate','classification.apply','classification.rollback','media.musicbrainz-discography-cleanup') THEN 2
  WHEN "type" IN ('auth.cleanup','jobs.cleanup-history','admin.export-cleanup','tier-lists.preview-cleanup','media.rating-stats-reconcile','reputation.promote-trusted') THEN 1
  ELSE 0 END
WHERE "status" IN ('queued','running');
--> statement-breakpoint
-- One active run per periodic MusicBrainz tracklist job. The oldest run owns its checkpoint;
-- revoke duplicate leases atomically so pre-migration workers cannot commit through their guard.
WITH ranked AS (
  SELECT id, first_value(id) OVER (PARTITION BY job_id ORDER BY created_at,id) AS retained_id,
    row_number() OVER (PARTITION BY job_id ORDER BY created_at,id) AS position
  FROM job_runs WHERE type='media.musicbrainz-tracklists' AND job_id IS NOT NULL AND status IN ('queued','running')
)
UPDATE job_runs r SET status='cancelled',cancelled_at=now(),finished_at=now(),updated_at=now(),
  lock_token=NULL,lock_expires_at=NULL,locked_at=NULL,locked_by=NULL,
  error_code='job-run-coalesced',error_message='Дублирующий запуск объединён с запуском #' || ranked.retained_id::text || '.',
  payload=r.payload || jsonb_build_object('coalescedIntoRunId',ranked.retained_id)
FROM ranked WHERE r.id=ranked.id AND ranked.position>1;
--> statement-breakpoint
ALTER TABLE "job_runs" ADD CONSTRAINT "job_runs_scheduling_check" CHECK (
  ("queue" IS NULL AND "priority" IS NULL AND "status" NOT IN ('queued','running')) OR
  ("queue" IS NOT NULL AND "queue" IN ('critical','interactive','background') AND "priority" IS NOT NULL AND "priority" IN (0,1,2))
);
--> statement-breakpoint
DROP INDEX "job_runs_queue_idx";
--> statement-breakpoint
CREATE INDEX "job_runs_queue_priority_available_idx" ON "job_runs" ("queue","priority","available_at","id") WHERE "status"='queued';
--> statement-breakpoint
CREATE INDEX "job_runs_queue_available_idx" ON "job_runs" ("queue","available_at","id") WHERE "status"='queued';
--> statement-breakpoint
CREATE UNIQUE INDEX "job_runs_musicbrainz_tracklists_active_unique" ON "job_runs" ("job_id")
WHERE "type"='media.musicbrainz-tracklists' AND "job_id" IS NOT NULL AND "status" IN ('queued','running');
