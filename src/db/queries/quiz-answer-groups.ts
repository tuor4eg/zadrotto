import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { franchises, mediaItems, quizAnswerGroups, quizAnswerOptions } from "@/db/schema";
import type { DbTransaction } from "@/db/transaction";

export type QuizAnswerGroupInput =
  | { mediaItemIds: number[] }
  | { seriesId: number; includeDescendants?: boolean };

export class QuizAnswerGroupError extends Error {}

function validId(id: unknown) {
  return typeof id === "number" && Number.isInteger(id) && id > 0 && id <= 2147483647;
}

export function validateQuizAnswerGroups(groups: QuizAnswerGroupInput[], preview = false) {
  if (!Array.isArray(groups) || (!preview && groups.length < 2)) {
    throw new QuizAnswerGroupError("Добавьте минимум два правильных ответа.");
  }
  groups.forEach((group, i) => {
    if (!group || typeof group !== "object" || ("seriesId" in group
      ? !validId(group.seriesId) || "mediaItemIds" in group || ![undefined, true, false].includes(group.includeDescendants)
      : !Array.isArray(group.mediaItemIds) || !group.mediaItemIds.length || !group.mediaItemIds.every(validId))) {
      throw new QuizAnswerGroupError(`Ответ №${i + 1} — выберите серию или добавьте записи.`);
    }
  });
}

// Expand all series in one statement. Repeated links within a branch count once.
export async function resolveQuizGroups(
  tx: Pick<DbTransaction, "execute">,
  groups: QuizAnswerGroupInput[],
  mediaTypes: string[],
) {
  const sources = groups.map((group, index) => "seriesId" in group
    ? { index, root: group.seriesId, children: group.includeDescendants ?? true }
    : { index, ids: group.mediaItemIds });
  const rows = await tx.execute<{ idx: number; id: number; title: string }>(sql`
    with recursive sources as (
      select * from jsonb_to_recordset(${JSON.stringify(sources)}::text::jsonb)
        as src(index int, root int, children boolean, ids int[])
    ), branch(idx, id, children) as (
      select s.index, f.id, s.children from sources s
      join franchises f on f.id = s.root and f.publication_status = 'published'
      union
      select b.idx, f.id, true from branch b
      join franchises f on f.parent_id = b.id and f.publication_status = 'published'
      where b.children
    ), candidates(idx, id) as (
      select index, unnest(ids) from sources
      union
      select b.idx, l.media_item_id from branch b
      join media_item_franchises l on l.franchise_id = b.id and l.publication_status = 'published'
    )
    select c.idx, m.id, m.title from candidates c
    join media_items m on m.id = c.id and m.publication_status = 'published'
    join media_types t on t.code = m.media_type and t.is_publicly_available
    where m.media_type in (select jsonb_array_elements_text(${JSON.stringify(mediaTypes)}::text::jsonb))
    order by c.idx, m.id
  `);
  const result = groups.map(() => new Map<number, string>());
  for (const row of rows) result[row.idx].set(row.id, row.title);
  return result;
}

export function orderedQuizOptions(groups: QuizAnswerGroupInput[], resolved: Map<number, string>[]) {
  const seen = new Map<number, number>();
  return groups.map((group, index) => {
    const matches = resolved[index];
    const ids = "seriesId" in group ? [...matches.keys()] : group.mediaItemIds;
    if (!ids.length || ids.some(id => !matches.has(id))) {
      throw new QuizAnswerGroupError(`Ответ №${index + 1} — нужны опубликованные записи допустимых типов. Проверьте состав и доступность записей.`);
    }
    for (const id of ids) {
      const previous = seen.get(id);
      if (previous !== undefined) {
        const where = previous === index ? `в ответе №${index + 1}` : `в ответах №${previous + 1} и №${index + 1}`;
        throw new QuizAnswerGroupError(`Запись «${matches.get(id)}» (#${id}) повторяется ${where}.`);
      }
      seen.set(id, index);
    }
    return ids;
  });
}

export async function saveQuizAnswerGroups(tx: DbTransaction, quizId: number, groups: QuizAnswerGroupInput[], mediaTypes: string[]) {
  validateQuizAnswerGroups(groups);
  const options = orderedQuizOptions(groups, await resolveQuizGroups(tx, groups, mediaTypes));
  await tx.delete(quizAnswerGroups).where(eq(quizAnswerGroups.quizId, quizId));
  const rows = groups.map((group, position) => ({
    quizId, position,
    seriesId: "seriesId" in group ? group.seriesId : null,
    includeDescendants: "seriesId" in group && (group.includeDescendants ?? true),
  }));
  for (let start = 0; start < rows.length; start += 1000) {
    const inserted = await tx.insert(quizAnswerGroups).values(rows.slice(start, start + 1000)).returning();
    const items = inserted.flatMap(group => options[group.position].map((mediaItemId, position) => ({
      quizId, groupId: group.id, mediaItemId, position,
    })));
    for (let offset = 0; offset < items.length; offset += 1000) {
      await tx.insert(quizAnswerOptions).values(items.slice(offset, offset + 1000));
    }
  }
}

export type AdminAnswerGroup = {
  seriesId: number | null;
  seriesTitle: string | null;
  includeDescendants: boolean;
  items: { id: number; title: string; mediaType: string }[];
};

export async function getQuizAnswerGroupsInput(tx: DbTransaction, quizId: number): Promise<QuizAnswerGroupInput[]> {
  const groups = await getAdminAnswerGroups(quizId, tx);
  return groups.map(group => group.seriesId === null
    ? { mediaItemIds: group.items.map(item => item.id) }
    : { seriesId: group.seriesId, includeDescendants: group.includeDescendants });
}

export async function getAdminAnswerGroups(quizId: number, tx: Pick<DbTransaction, "select"> = db) {
  const rows = await tx.select({
    groupId: quizAnswerGroups.id,
    seriesId: quizAnswerGroups.seriesId,
    seriesTitle: franchises.title,
    includeDescendants: quizAnswerGroups.includeDescendants,
    item: { id: mediaItems.id, title: mediaItems.title, mediaType: mediaItems.mediaType },
  }).from(quizAnswerGroups)
    .innerJoin(quizAnswerOptions, eq(quizAnswerOptions.groupId, quizAnswerGroups.id))
    .innerJoin(mediaItems, eq(mediaItems.id, quizAnswerOptions.mediaItemId))
    .leftJoin(franchises, eq(franchises.id, quizAnswerGroups.seriesId))
    .where(eq(quizAnswerGroups.quizId, quizId))
    .orderBy(asc(quizAnswerGroups.position), asc(quizAnswerOptions.position));
  const groups = new Map<number, AdminAnswerGroup>();
  for (const { groupId, item, ...source } of rows) {
    const group: AdminAnswerGroup = groups.get(groupId) ?? { ...source, items: [] };
    group.items.push(item);
    groups.set(groupId, group);
  }
  return [...groups.values()];
}
