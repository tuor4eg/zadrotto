import { getJobExecutionContext } from "./execution-context";
import type { JobRunSource } from "./model";

export const JOB_QUEUES = ["critical", "interactive", "background"] as const;
export type JobQueue = typeof JOB_QUEUES[number];
export type JobPriority = 0 | 1 | 2;
export type JobScheduling = { queue: JobQueue; priority: JobPriority };
type Policy = JobScheduling | "dynamic";
const critical: JobScheduling = { queue: "critical", priority: 2 };
const interactiveHigh: JobScheduling = { queue: "interactive", priority: 2 };
const interactive: JobScheduling = { queue: "interactive", priority: 1 };
const backgroundHigh: JobScheduling = { queue: "background", priority: 2 };
const backgroundNormal: JobScheduling = { queue: "background", priority: 1 };
const background: JobScheduling = { queue: "background", priority: 0 };
/** Exhaustive registered-type policy. New job types must choose their resource budget explicitly. */
export const JOB_SCHEDULING_POLICY: Readonly<Record<string, Policy>> = {
  "auth.email-outbox-delivery": critical,
  "notifications.transport-delivery": critical,
  "provider.quota-alerts": critical,
  "domain-events.dispatch": critical,
  "moderation.auto-check": interactiveHigh,
  "media.musicbrainz-discography": interactiveHigh,
  "media.musicbrainz-work-import": interactiveHigh,
  "media.creator-request-apply": interactiveHigh,
  "media.genre-request-apply": interactiveHigh,
  "media.platform-request-apply": interactiveHigh,
  "media.genre-series-apply": interactiveHigh,
  "tier-lists.preview-generate": interactive,
  "media.creator-image-fill": interactive,
  "media.creator-image-refresh": interactive,
  "media.anilist-creator-approve": interactive,
  "media.tmdb-director-approve": interactive,
  "media.tmdb-company-approve": interactive,
  "media.game-company-enrich": interactive,
  "media.editorial-summary-generate": interactive,
  "media.title-part-poster": "dynamic",
  "media.metadata-backfill": "dynamic",
  "provider.snapshots": "dynamic",
  "media.creator-fields-fill": "dynamic",
  "media.creator-request-auto-approve": "dynamic",
  "admin.export-generate": backgroundHigh,
  "classification.apply": backgroundHigh,
  "classification.rollback": backgroundHigh,
  "media.musicbrainz-discography-cleanup": backgroundHigh,
  "auth.cleanup": backgroundNormal,
  "jobs.cleanup-history": backgroundNormal,
  "admin.export-cleanup": backgroundNormal,
  "tier-lists.preview-cleanup": backgroundNormal,
  "media.rating-stats-reconcile": backgroundNormal,
  "quiz.finalize-guess-all": backgroundNormal,
  "reputation.promote-trusted": backgroundNormal,
  "media.musicbrainz-tracklists": background,
  "media.tmdb-season-episodes": background,
  "wikidata.refresh-external-ids": background,
  "collection-import.kinopoisk": background,
  "media.musicbrainz-discography-backfill": background,
  "reviews.body-length-backfill": background,
  "media.creator-name-localization": background,
  "media.comic-vine-issue-creators": background,
  "media.creator-images-backfill": background,
  "media.platform-logos-sync": background,
  "media.cover-thumbnails-backfill": background,
  "media.covers-reconcile": background,
  "media.creator-images-reconcile": background,
  "media.metadata-refresh": background,
  "media.anime-shikimori-backfill": background,
  "media.editorial-summary-sweep": background,
  "achievements.backfill": background,
  "reputation.initialize": background,
};
export function isJobQueue(value: unknown): value is JobQueue { return JOB_QUEUES.some(queue => queue === value); }
export function isJobPriority(value: unknown): value is JobPriority { return value === 0 || value === 1 || value === 2; }
const ids = (value: unknown) => Array.isArray(value) ? value.length : 0;
function musicBrainzPoster(type: string, payload: Record<string, unknown>) {
  return type === "media.title-part-poster" && Boolean(payload.source && typeof payload.source === "object" && (payload.source as {provider?: unknown}).provider === "musicbrainz");
}
function dynamic(type: string, payload: Record<string, unknown>): JobScheduling {
  switch (type) {
    case "media.title-part-poster": return /^https:\/\/image\.tmdb\.org\//.test(String(payload.imageUrl)) ? interactive : background;
    case "media.metadata-backfill": return Number.isSafeInteger(payload.mediaItemId) && Number(payload.mediaItemId) > 0 ? interactiveHigh : background;
    case "provider.snapshots": return ["mediaItemIds", "creatorIds", "bindingIds", "profileTargets"].reduce((sum,key) => sum + ids(payload[key]),0) === 1 ? interactive : background;
    case "media.creator-fields-fill": return ids(payload.creatorIds) === 1 ? interactive : background;
    case "media.creator-request-auto-approve": return ids(payload.requestIds) > 0 ? interactive : background;
    default: throw new Error("UNKNOWN_JOB_SCHEDULING_POLICY");
  }
}
export function getJobScheduling(input: { type: string; payload: Record<string, unknown>; source?: JobRunSource; queue?: JobQueue; priority?: JobPriority }): JobScheduling {
  if (!Object.hasOwn(JOB_SCHEDULING_POLICY,input.type)) throw new Error(`UNKNOWN_JOB_SCHEDULING_POLICY: ${input.type}`);
  const policy = JOB_SCHEDULING_POLICY[input.type];
  const base = policy === "dynamic" ? dynamic(input.type,input.payload) : policy;
  const fixed = base.queue === "critical" ? critical : musicBrainzPoster(input.type,input.payload) ? background : null;
  if (input.queue !== undefined || input.priority !== undefined) {
    if (!isJobQueue(input.queue) || !isJobPriority(input.priority) || fixed && input.queue !== fixed.queue) throw new Error("INVALID_JOB_SCHEDULING");
    // Retry carries the stored priority, including an administrator's queued-only override.
    return { queue: input.queue, priority: input.priority };
  }
  const parent = getJobExecutionContext();
  if (parent?.type === input.type && (!fixed || parent.queue === fixed.queue)) return { queue:parent.queue,priority:parent.priority };
  if (fixed) return { ...fixed };
  if (parent?.queue === "background" && base.queue === "interactive") return { ...background };
  return { ...base };
}
export type JobRunValuesInput = {
  type: string; payload: Record<string, unknown>; source: JobRunSource;
  maxAttempts: number; timeoutSeconds: number; retryBaseSeconds: number; retryMaxSeconds: number;
  queue?: JobQueue; priority?: JobPriority; status?: string;
  availableAt?: Date; scheduledFor?: Date; createdByAdminId?: number | null; jobId?: number | null; retryOfRunId?: number | null;
};
export function buildJobRunValues(input: JobRunValuesInput, now = new Date()) {
  return { ...input, ...getJobScheduling(input), availableAt: input.availableAt ?? now, scheduledFor: input.scheduledFor ?? now,
    createdByAdminId: input.createdByAdminId ?? null, jobId: input.jobId ?? null, retryOfRunId: input.retryOfRunId ?? null };
}
