import type { ProviderDailyQuotaExhaustion } from "@/lib/covers/provider-quota-alert-model";

export const DOMAIN_EVENT_TYPES = [
  "provider.daily-quota-exhausted",
  "author.accounts.merged",
  "rating.created",
  "tier-list.created",
  "review.published",
  "review.submitted",
  "review.approved",
  "review.rejected",
  "friend.accepted",
  "quiz.completed",
  "quiz.answer.found",
  "media.published",
  "media.submitted",
  "media.approved",
  "media.rejected",
  "automoderation.approved",
  "media-tag.changed",
  "media-franchise.published",
  "media-franchise.submitted",
  "media-franchise.approved",
  "media-franchise.rejected",
  "media-franchise.removal.requested",
  "media-franchise.removal.approved",
  "media-franchise.removal.rejected",
  "media-franchise.removed",
  "franchise.parent.changed",
  "franchise.submitted",
  "franchise.approved",
  "franchise.rejected",
  "genre-request.created",
  "platform-request.created",
  "creator-request.created",
  "author.registration.submitted",
  "bug-report.created",
  "bug-report.confirmed",
  "bug-report.rejected",
  "author.level-achieved",
  "author.trusted-granted",
] as const;

export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[number];

export type DomainEventPayloads = {
  "provider.daily-quota-exhausted": ProviderDailyQuotaExhaustion;
  "author.accounts.merged": { authorId: number; sourceAuthorId: number; mergeId: string };
  "tier-list.created": { authorId: number; tierListId: number };
  "rating.created": { authorId: number; mediaItemId: number; partId?: number };
  "review.published": { authorId: number; mediaItemId: number };
  "review.submitted": { authorId: number; contributionId: number; mediaItemId: number };
  "review.approved": { authorId: number; contributionId: number; mediaItemId: number };
  "review.rejected": { authorId: number; contributionId: number; mediaItemId: number };
  "friend.accepted": {
    acceptedByAuthorId: number;
    friendshipId: number;
    requestedByAuthorId: number;
  };
  "quiz.answer.found": { authorId: number; quizId: number; mediaType: string };
  "quiz.completed": {
    authorId: number;
    outcome: "correct" | "exhausted" | "partial";
    quizId: number;
  };
  "media.published": { mediaItemId: number };
  "media.submitted": { authorId: number; mediaItemId: number; moderationRevision: number };
  "media.approved": { authorId: number; mediaItemId: number };
  "media.rejected": { authorId: number; mediaItemId: number };
  "automoderation.approved": {
    authorId: number;
    checkId: number;
    subjectKey: string;
    subjectType: "media-item";
  };
  "media-tag.changed": { mediaItemId: number; tagId: number };
  "media-franchise.published": {
    authorId?: number;
    contributionKind?: "existing-series-link" | "new-series-with-link";
    franchiseId: number;
    mediaItemId: number;
  };
  "media-franchise.submitted": { authorId: number; franchiseId: number; mediaItemId: number };
  "media-franchise.approved": { authorId: number; franchiseId: number; mediaItemId: number };
  "media-franchise.rejected": { authorId: number; franchiseId: number; mediaItemId: number };
  "media-franchise.removal.requested": { authorId: number; franchiseId: number; mediaItemId: number };
  "media-franchise.removal.approved": { authorId: number; franchiseId: number; mediaItemId: number };
  "media-franchise.removal.rejected": { authorId: number; franchiseId: number; mediaItemId: number };
  "media-franchise.removed": { authorId: number; franchiseId: number; mediaItemId: number };
  "franchise.parent.changed": {
    franchiseId: number;
    nextParentId: number | null;
    previousParentId: number | null;
  };
  "franchise.submitted": { authorId: number; franchiseId: number };
  "franchise.approved": { authorId: number; franchiseId: number };
  "franchise.rejected": { authorId: number; franchiseId: number };
  "genre-request.created": { requestId: number };
  "platform-request.created": { requestId: number };
  "creator-request.created": { requestId: number };
  "author.registration.submitted": { authorId: number };
  "bug-report.created": { authorId: number; bugReportId: number };
  "bug-report.confirmed": { authorId: number; bugReportId: number };
  "bug-report.rejected": { authorId: number; bugReportId: number };
  "author.level-achieved": { authorId: number; level: number; previousLevel: number };
  "author.trusted-granted": { authorId: number };
};

export type DomainEventInput<TType extends DomainEventType = DomainEventType> = {
  actorAuthorId: number | null;
  aggregateId: string;
  aggregateType: string;
  occurredAt?: Date;
  payload: DomainEventPayloads[TType];
  schemaVersion?: number;
  type: TType;
};

export type PersistedDomainEvent<TType extends DomainEventType = DomainEventType> = {
  actorAuthorId: number | null;
  aggregateId: string;
  aggregateType: string;
  id: string;
  occurredAt: Date;
  payload: DomainEventPayloads[TType];
  schemaVersion: number;
  type: TType;
};

export function isDomainEventType(value: string): value is DomainEventType {
  return (DOMAIN_EVENT_TYPES as readonly string[]).includes(value);
}
