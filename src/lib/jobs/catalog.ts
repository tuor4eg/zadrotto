import { JobError } from "./types";

export type JobManualPlacement = "general" | "domain" | "migration" | "none";

const GENERAL = new Set([
  "wikidata.refresh-external-ids",
  "media.musicbrainz-tracklists",
  "media.tmdb-season-episodes",
  "media.musicbrainz-discography-backfill",
  "media.musicbrainz-discography-cleanup",
  "media.comic-vine-issue-creators", "media.creator-name-localization",
  "media.creator-request-auto-approve",
  "media.creator-images-backfill", "media.metadata-backfill", "media.cover-thumbnails-backfill",
  "media.covers-reconcile", "media.creator-images-reconcile", "media.rating-stats-reconcile", "auth.email-outbox-delivery", "domain-events.dispatch",
  "notifications.transport-delivery", "provider.quota-alerts",
]);
const DOMAIN = new Set([
  "provider.snapshots", "media.creator-fields-fill", "media.creator-image-refresh", "media.platform-logos-sync", "achievements.backfill",
  "reputation.initialize", "media.genre-series-apply",
]);
export type JobMigrationDefinition = { description: string; form: "tmdb" | "bgg" | "fantlab" | "empty" };
/** Completed production transfers are retired; active transfers remain manually restartable. */
// classification.apply/rollback intentionally have no generic manual placement:
// only the preview/confirmation card in tools/jobs/migrations may approve their journal.
export const JOB_MIGRATIONS: Readonly<Record<string, JobMigrationDefinition>> = {
  "reviews.body-length-backfill": {
    description: "Заполнение счётчика видимого текста старых рецензий. Запускается автоматически после миграции; повторный запуск безопасен.",
    form: "empty",
  },
};

export function getJobManualPlacement(type: string): JobManualPlacement {
  if (GENERAL.has(type)) return "general";
  if (DOMAIN.has(type)) return "domain";
  if (Object.hasOwn(JOB_MIGRATIONS, type)) return "migration";
  return "none";
}

export function assertJobManualPlacement(type: string, placement: JobManualPlacement) {
  if (getJobManualPlacement(type) !== placement) {
    throw new JobError("manual-placement", "Эта операция недоступна в выбранном разделе задач.", { retryable: false });
  }
}

export function getMigrationDefinition(type: string) {
  return Object.hasOwn(JOB_MIGRATIONS, type) ? JOB_MIGRATIONS[type] : null;
}
