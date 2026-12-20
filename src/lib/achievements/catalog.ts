import { creatorCreditsSql, creatorAdaptationsSql } from "@/db/queries/creator-membership";
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

import { bugReports, contributions, mediaItems, quizParticipants, quizzes, ratings } from "@/db/schema";
import { publicTagMediaItemIdsSql } from "@/db/queries/tag-membership";
import { publishedSeriesMediaItemIdsSql } from "@/db/queries/series-membership";
import type { DbTransaction } from "@/db/transaction";
import type { DomainEventType } from "@/lib/domain-events/catalog";

export const ACHIEVEMENT_MECHANIC_CODES = [
  "rating.authored.count",
  "review.authored.count",
  "media.authored.count",
  "quiz.correct.count",
  "quiz.win.count",
  "bug-report.confirmed.count",
] as const;
export type AchievementMechanicCode = (typeof ACHIEVEMENT_MECHANIC_CODES)[number];
export type CountMechanicParams = { mediaType?: string; seriesId?: number; tagId?: number; creatorId?: number; creatorRoleIds?: number[]; includeAdaptations?: boolean };
export type QuizCountMechanicParams = { mediaType?: string };
export type EmptyMechanicParams = Record<string, never>;

export type MechanicParameterDefinition = {
  code: string;
  label: string;
  required: boolean;
  type: "mediaType" | "series" | "tag" | "creator";
};
export type AchievementMechanicInstance<TParams = unknown> = { achievementId: number; params: TParams };
export type AchievementProgress = { achievementId: number; authorId: number; value: number };
export type AchievementMechanicDefinition<TParams = unknown> = {
  code: AchievementMechanicCode;
  label: string;
  eventTypes: readonly DomainEventType[];
  params: readonly MechanicParameterDefinition[];
  parseParams: (value: unknown) => TParams;
  evaluateBatch: (input: {
    tx: DbTransaction;
    authorIds: readonly number[];
    instances: readonly AchievementMechanicInstance<TParams>[];
  }) => Promise<AchievementProgress[]>;
};

type CountInstanceGroup = { achievementIds: number[]; params: CountMechanicParams };

function parseCountParams(value: unknown): CountMechanicParams {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Параметры механики должны быть объектом.");
  const source = value as Record<string, unknown>;
  if (Object.keys(source).some((key) => key !== "mediaType" && key !== "seriesId" && key !== "tagId" && key !== "creatorId" && key !== "creatorRoleIds" && key !== "includeAdaptations")) throw new Error("Механика получила неподдерживаемый параметр.");
  if (source.mediaType !== undefined && (typeof source.mediaType !== "string" || source.mediaType.trim() === "")) throw new Error("mediaType должен быть непустой строкой.");
  if (source.seriesId !== undefined && (!Number.isSafeInteger(source.seriesId) || Number(source.seriesId) < 1)) throw new Error("seriesId должен быть положительным целым числом.");
  if (source.tagId !== undefined && (!Number.isSafeInteger(source.tagId) || Number(source.tagId) < 1)) throw new Error("tagId должен быть положительным целым числом.");
  const { creatorId, creatorRoleIds, includeAdaptations } = source;
  const validId = (id: unknown): id is number => typeof id === "number" && Number.isInteger(id) && id > 0 && id <= 2147483647;
  if ([source.seriesId, source.tagId, creatorId].filter(id => id !== undefined).length > 1) throw new Error("Выберите только серию, тег или создателя.");
  if (creatorId !== undefined && !validId(creatorId)) throw new Error("Некорректный создатель.");
  if (creatorId === undefined && (creatorRoleIds !== undefined || includeAdaptations !== undefined)) throw new Error("Выберите создателя.");
  if (creatorRoleIds !== undefined && (!Array.isArray(creatorRoleIds) || !creatorRoleIds.every(validId))) throw new Error("Некорректные роли.");
  if (includeAdaptations !== undefined && typeof includeAdaptations !== "boolean") throw new Error("Некорректный признак адаптаций.");
  return {
    ...(creatorId === undefined ? {} : { creatorId }),
    ...(creatorRoleIds?.length ? { creatorRoleIds: [...new Set<number>(creatorRoleIds)].sort((a,b) => a-b) } : {}),
    ...(includeAdaptations ? { includeAdaptations } : {}),
    ...(source.tagId === undefined ? {} : { tagId: Number(source.tagId) }),
    ...(source.mediaType === undefined ? {} : { mediaType: String(source.mediaType).trim() }),
    ...(source.seriesId === undefined ? {} : { seriesId: Number(source.seriesId) }),
  };
}

function parseEmptyParams(value: unknown): EmptyMechanicParams {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length > 0) {
    throw new Error("Механика не принимает параметры.");
  }
  return {};
}

function parseQuizCountParams(value: unknown): QuizCountMechanicParams {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Параметры механики должны быть объектом.");
  const source = value as Record<string, unknown>;
  if (Object.keys(source).some((key) => key !== "mediaType")) throw new Error("Механика получила неподдерживаемый параметр.");
  if (source.mediaType !== undefined && (typeof source.mediaType !== "string" || source.mediaType.trim() === "")) throw new Error("mediaType должен быть непустой строкой.");
  return source.mediaType === undefined ? {} : { mediaType: source.mediaType.trim() };
}

function groupCountInstances(instances: readonly AchievementMechanicInstance<CountMechanicParams>[]) {
  const groups = new Map<string, CountInstanceGroup>();
  for (const instance of instances) {
    const key = JSON.stringify({ mediaType: instance.params.mediaType ?? null, seriesId: instance.params.seriesId ?? null, tagId: instance.params.tagId ?? null, creatorId: instance.params.creatorId, roles: instance.params.creatorRoleIds, adaptations: instance.params.includeAdaptations });
    const group = groups.get(key) ?? { achievementIds: [], params: instance.params };
    groups.set(key, { ...group, achievementIds: [...group.achievementIds, instance.achievementId] });
  }
  return [...groups.values()];
}

function membershipFilter(mediaItemId: SQLWrapper, params: CountMechanicParams): SQL {
  const { creatorId, seriesId, tagId } = params;
  if (creatorId !== undefined) {
    const credits = creatorCreditsSql(creatorId, params.creatorRoleIds);
    const adaptations = params.includeAdaptations
      ? sql`union all ${creatorAdaptationsSql(creatorId, sql`media_items.publication_status = 'published' and media_types.is_publicly_available`)}`
      : sql``;
    return sql`${mediaItemId} in (${credits} ${adaptations})`;
  }
  if (tagId !== undefined) return sql`${mediaItemId} in (${publicTagMediaItemIdsSql(sql`${tagId}`)})`;
  if (seriesId === undefined) return sql`true`;
  return sql`${mediaItemId} in (${publishedSeriesMediaItemIdsSql(sql`${seriesId}`)})`;
}

function mapCountProgress(rows: Iterable<Record<string, unknown>>, groupedInstances: readonly CountInstanceGroup[]) {
  return Array.from(rows).flatMap((row) =>
    groupedInstances[Number(row.groupIndex)]!.achievementIds.map((achievementId) => ({
      achievementId, authorId: Number(row.authorId), value: Number(row.value),
    })),
  );
}

async function evaluateAuthoredCount(input: {
  tx: DbTransaction;
  authorIds: readonly number[];
  instances: readonly AchievementMechanicInstance<CountMechanicParams>[];
  source: "rating" | "review";
}) {
  if (input.authorIds.length === 0 || input.instances.length === 0) return [];
  const groupedInstances = groupCountInstances(input.instances);
  const authorId = input.source === "rating" ? ratings.authorId : contributions.authorId;
  const mediaItemId = input.source === "rating" ? ratings.mediaItemId : contributions.primaryMediaItemId;
  const sourceTable = input.source === "rating" ? ratings : contributions;
  const sourceFilter = input.source === "rating" ? sql`true` : sql`${contributions.type} = 'review' and ${contributions.status} = 'published'`;
  const authorFilter = sql`${authorId} in (${sql.join(input.authorIds.map((id) => sql`${id}`), sql`, `)})`;
  if (groupedInstances.length === 1) {
    // A single narrow series/type can use its selective index path before aggregation.
    const { params } = groupedInstances[0];
    const result = await input.tx.execute(sql`
      select 0::int as "groupIndex", ${authorId}::int as "authorId",
        count(distinct ${mediaItemId})::int as "value"
      from ${sourceTable} inner join ${mediaItems} on ${mediaItems.id} = ${mediaItemId}
      where ${authorFilter} and ${mediaItems.publicationStatus} = 'published' and ${sourceFilter}
        and ${params.mediaType === undefined ? sql`true` : sql`${mediaItems.mediaType} = ${params.mediaType}`}
        and ${membershipFilter(mediaItemId, params)}
      group by ${authorId}
    `);
    return mapCountProgress(result as Iterable<Record<string, unknown>>, groupedInstances);
  }
  // One source scan for all configurations: UNION branches multiply planner costs and JIT work.
  // Keep DISTINCT: several published reviews may refer to the same record.
  const counts = groupedInstances.map((instance, groupIndex) => sql`
    count(distinct ${mediaItemId}) filter (where
      ${instance.params.mediaType === undefined ? sql`true` : sql`${mediaItems.mediaType} = ${instance.params.mediaType}`}
      and ${membershipFilter(mediaItemId, instance.params)}
    )::int as ${sql.identifier(`count_${groupIndex}`)}
  `);
  const result = await input.tx.execute(sql`
    select ${authorId}::int as "authorId", ${sql.join(counts, sql`, `)}
    from ${sourceTable}
    inner join ${mediaItems} on ${mediaItems.id} = ${mediaItemId}
    where ${authorFilter}
      and ${mediaItems.publicationStatus} = 'published' and ${sourceFilter}
    group by ${authorId}
  `);
  return Array.from(result as Iterable<Record<string, unknown>>).flatMap((row) =>
    groupedInstances.flatMap((group, groupIndex) => {
      const value = Number(row[`count_${groupIndex}`]);
      // The previous grouped query omitted author/configuration pairs without matches.
      return value > 0 ? group.achievementIds.map((achievementId) => ({
        achievementId, authorId: Number(row.authorId), value,
      })) : [];
    }),
  );
}

/** Demo guest progress: count published media items by code with the same filters as rating.authored.count. */
export async function countRatingAuthoredForMediaCodes(input: {
  tx: DbTransaction;
  mediaItemCodes: readonly string[];
  instances: readonly AchievementMechanicInstance<CountMechanicParams>[];
}) {
  if (input.mediaItemCodes.length === 0 || input.instances.length === 0) return [];
  const groupedInstances = groupCountInstances(input.instances);
  const codeList = sql.join(input.mediaItemCodes.map((code) => sql`${code}`), sql`, `);
  const queries = groupedInstances.map((instance, groupIndex) => sql`select ${groupIndex}::int as "groupIndex",
      count(distinct ${mediaItems.id})::int as "value"
    from ${mediaItems}
    where ${mediaItems.code} in (${codeList})
      and ${mediaItems.publicationStatus} = 'published'
      and ${instance.params.mediaType === undefined ? sql`true` : sql`${mediaItems.mediaType} = ${instance.params.mediaType}`}
      and ${membershipFilter(mediaItems.id, instance.params)}`);
  const result = await input.tx.execute(sql.join(queries, sql` union all `));
  return Array.from(result as Iterable<Record<string, unknown>>).flatMap((row) =>
    groupedInstances[Number(row.groupIndex)]!.achievementIds.map((achievementId) => ({
      achievementId,
      value: Number(row.value),
    })),
  );
}

async function evaluateCreatedMediaCount(input: {
  tx: DbTransaction;
  authorIds: readonly number[];
  instances: readonly AchievementMechanicInstance<CountMechanicParams>[];
}) {
  if (input.authorIds.length === 0 || input.instances.length === 0) return [];
  const groupedInstances = groupCountInstances(input.instances);
  const queries = groupedInstances.map((instance, groupIndex) => sql`select ${groupIndex}::int as "groupIndex",
      ${mediaItems.createdByAuthorId}::int as "authorId",
      count(${mediaItems.id})::int as "value"
    from ${mediaItems}
    where ${mediaItems.createdByAuthorId} in (${sql.join(input.authorIds.map((id) => sql`${id}`), sql`, `)})
      and ${mediaItems.publicationStatus} = 'published'
      and ${instance.params.mediaType === undefined ? sql`true` : sql`${mediaItems.mediaType} = ${instance.params.mediaType}`}
      and ${membershipFilter(mediaItems.id, instance.params)}
    group by ${mediaItems.createdByAuthorId}`);
  const result = await input.tx.execute(sql.join(queries, sql` union all `));
  return mapCountProgress(result as Iterable<Record<string, unknown>>, groupedInstances);
}

async function evaluateQuizCount(input: {
  tx: DbTransaction;
  authorIds: readonly number[];
  instances: readonly AchievementMechanicInstance<QuizCountMechanicParams>[];
}) {
  if (input.authorIds.length === 0 || input.instances.length === 0) return [];
  const groups = new Map<string | null, number[]>();
  for (const instance of input.instances) {
    const mediaType = instance.params.mediaType ?? null;
    groups.set(mediaType, [...(groups.get(mediaType) ?? []), instance.achievementId]);
  }
  const groupedInstances = [...groups].map(([mediaType, achievementIds]) => ({ achievementIds, mediaType }));
  const queries = groupedInstances.map((instance, groupIndex) => sql`select ${groupIndex}::int as "groupIndex",
      ${quizParticipants.authorId}::int as "authorId", count(*)::int as "value"
    from ${quizParticipants}
    inner join ${quizzes} on ${quizzes.id} = ${quizParticipants.quizId}
    left join ${mediaItems} on ${mediaItems.id} = ${quizzes.answerMediaItemId}
    where ${quizParticipants.authorId} in (${sql.join(input.authorIds.map((id) => sql`${id}`), sql`, `)})
      and (
        (${quizzes.type} = 'guess-all' and (${quizParticipants.mechanicState}->>'points')::int > 0
          and ${instance.mediaType === null ? sql`true` : sql`${quizParticipants.mechanicState}->'foundTypes' ? ${instance.mediaType}`})
        or (${quizzes.type} <> 'guess-all' and ${quizParticipants.outcome} = 'correct'
          and ${instance.mediaType === null ? sql`true` : sql`${mediaItems.mediaType} = ${instance.mediaType}`})
      )
    group by ${quizParticipants.authorId}`);
  const result = await input.tx.execute(sql.join(queries, sql` union all `));
  return Array.from(result as Iterable<Record<string, unknown>>).flatMap((row) =>
    groupedInstances[Number(row.groupIndex)]!.achievementIds.map((achievementId) => ({
      achievementId, authorId: Number(row.authorId), value: Number(row.value),
    })),
  );
}

async function evaluateConfirmedBugReportCount(input: {
  tx: DbTransaction;
  authorIds: readonly number[];
  instances: readonly AchievementMechanicInstance<EmptyMechanicParams>[];
}) {
  if (input.authorIds.length === 0 || input.instances.length === 0) return [];
  const result = await input.tx.execute(sql`select ${bugReports.authorId}::int as "authorId",
      count(*)::int as "value"
    from ${bugReports}
    where ${bugReports.authorId} in (${sql.join(input.authorIds.map((id) => sql`${id}`), sql`, `)})
      and ${bugReports.confirmedAt} is not null
    group by ${bugReports.authorId}`);
  return Array.from(result as Iterable<Record<string, unknown>>).flatMap((row) =>
    input.instances.map((instance) => ({
      achievementId: instance.achievementId,
      authorId: Number(row.authorId),
      value: Number(row.value),
    })),
  );
}

export const achievementMechanicRegistry: readonly AchievementMechanicDefinition[] = [
  {
    code: "rating.authored.count", label: "Количество поставленных оценок",
    eventTypes: ["rating.created", "media.published", "media-franchise.published", "franchise.parent.changed", "media-tag.changed"],
    params: [
      { code: "mediaType", label: "Тип медиа", required: false, type: "mediaType" },
      { code: "seriesId", label: "Франшиза или цикл", required: false, type: "series" },
      { code: "creatorId", label: "Создатель", required: false, type: "creator" },
      { code: "tagId", label: "Тег", required: false, type: "tag" },
    ],
    parseParams: parseCountParams,
    evaluateBatch: (input) => evaluateAuthoredCount({
      ...input,
      instances: input.instances as readonly AchievementMechanicInstance<CountMechanicParams>[],
      source: "rating",
    }),
  },
  {
    code: "review.authored.count", label: "Количество опубликованных рецензий",
    eventTypes: ["review.published", "media.published", "media-franchise.published", "franchise.parent.changed", "media-tag.changed"],
    params: [
      { code: "mediaType", label: "Тип медиа", required: false, type: "mediaType" },
      { code: "seriesId", label: "Франшиза или цикл", required: false, type: "series" },
      { code: "creatorId", label: "Создатель", required: false, type: "creator" },
      { code: "tagId", label: "Тег", required: false, type: "tag" },
    ],
    parseParams: parseCountParams,
    evaluateBatch: (input) => evaluateAuthoredCount({
      ...input,
      instances: input.instances as readonly AchievementMechanicInstance<CountMechanicParams>[],
      source: "review",
    }),
  },
  {
    code: "media.authored.count", label: "Количество добавленных записей",
    eventTypes: ["media.published", "media-franchise.published", "franchise.parent.changed", "media-tag.changed"],
    params: [
      { code: "mediaType", label: "Тип медиа", required: false, type: "mediaType" },
      { code: "seriesId", label: "Франшиза или цикл", required: false, type: "series" },
      { code: "creatorId", label: "Создатель", required: false, type: "creator" },
      { code: "tagId", label: "Тег", required: false, type: "tag" },
    ],
    parseParams: parseCountParams,
    evaluateBatch: (input) => evaluateCreatedMediaCount({
      ...input,
      instances: input.instances as readonly AchievementMechanicInstance<CountMechanicParams>[],
    }),
  },
  {
    code: "quiz.correct.count", label: "Количество правильных ответов в квизах",
    eventTypes: ["quiz.completed", "quiz.answer.found"],
    params: [{ code: "mediaType", label: "Тип медиа правильного ответа", required: false, type: "mediaType" }],
    parseParams: parseQuizCountParams,
    evaluateBatch: (input) => evaluateQuizCount({
      ...input,
      instances: input.instances as readonly AchievementMechanicInstance<QuizCountMechanicParams>[],
    }),
  },
  {
    code: "quiz.win.count", label: "Количество правильных ответов в квизах (без фильтра)",
    eventTypes: ["quiz.completed", "quiz.answer.found"],
    params: [],
    parseParams: parseEmptyParams,
    evaluateBatch: (input) => evaluateQuizCount({
      ...input,
      instances: input.instances as readonly AchievementMechanicInstance<QuizCountMechanicParams>[],
    }),
  },
  {
    code: "bug-report.confirmed.count", label: "Количество подтверждённых багрепортов",
    eventTypes: ["bug-report.confirmed"],
    params: [],
    parseParams: parseEmptyParams,
    evaluateBatch: (input) => evaluateConfirmedBugReportCount({
      ...input,
      instances: input.instances as readonly AchievementMechanicInstance<EmptyMechanicParams>[],
    }),
  },
];

export function getAchievementMechanic(code: string) {
  return achievementMechanicRegistry.find((mechanic) => mechanic.code === code);
}
