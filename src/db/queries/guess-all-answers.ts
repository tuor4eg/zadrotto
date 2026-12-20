import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { authorMediaStatuses } from "@/db/schema";
import { getMediaItemTilesByIds } from "./media-item-tiles";

const pageSize = 20;

export async function getGuessAllAnswers(quizId: number, authorId: number, offset: number) {
  return db.transaction(async tx => {
    // Read visibility and page together. Never return unmatched groups before reveal.
    const rows = await tx.execute<{
      revealed: boolean; comment: string | null; found: boolean | null;
      entryId: number | null; seriesCode: string | null; seriesTitle: string | null;
    }>(sql`
      with access as (
        select q.id, q.comment, (q.ends_at <= now() or coalesce(p.outcome = 'correct',false)) as revealed
        from quizzes q left join quiz_participants p on p.quiz_id=q.id and p.author_id=${authorId}
        where q.id=${quizId} and q.enabled and q.type='guess-all' and q.starts_at<=now()
          and (q.ends_at<=now() or p.author_id is not null)
      )
      select access.revealed, case when access.revealed then access.comment end as comment,
        answers.found, m.id as "entryId", f.code as "seriesCode", f.title as "seriesTitle"
      from access
      left join lateral (
        select * from (
          select true as found, a.media_item_id, null::int as series_id, a.guessed_at, a.group_id as position
          from quiz_participant_answers a where a.quiz_id=access.id and a.author_id=${authorId}
          union all
          select false, o.media_item_id, g.series_id, null, g.position
          from quiz_answer_groups g
          left join quiz_answer_options o on g.series_id is null and o.quiz_id=g.quiz_id and o.group_id=g.id and o.position=0
          where access.revealed and g.quiz_id=access.id and not exists (
            select 1 from quiz_participant_answers a where a.quiz_id=g.quiz_id and a.author_id=${authorId} and a.group_id=g.id
          )
        ) candidates order by found desc, guessed_at, position limit ${pageSize + 1} offset ${offset}
      ) answers on true
      left join franchises f on f.id=answers.series_id and f.publication_status='published'
      left join media_items m on m.id=answers.media_item_id and m.publication_status='published'
        and exists (select 1 from media_types mt where mt.code=m.media_type and mt.is_publicly_available)
      order by answers.found desc, answers.guessed_at, answers.position
    `);
    if (!rows.length) return null;
    const page = rows.slice(0, pageSize).filter(row => row.found !== null);
    const ids = page.flatMap(row => row.entryId ? [row.entryId] : []);
    // On small pages JIT compilation of the shared tile projection dominated the query.
    if (ids.length) await tx.execute(sql`SET LOCAL jit = off`);
    const [tiles, statuses] = await Promise.all([
      getMediaItemTilesByIds(ids, authorId, tx),
      ids.length ? tx.select({ id: authorMediaStatuses.mediaItemId, status: authorMediaStatuses.status })
        .from(authorMediaStatuses).where(and(eq(authorMediaStatuses.authorId, authorId), inArray(authorMediaStatuses.mediaItemId, ids))) : [],
    ]);
    return {
      revealed: rows[0].revealed, comment: rows[0].comment, hasMore: rows.length > pageSize,
      items: page.map(row => {
        const item = tiles.find(tile => tile.id === row.entryId);
        return {
          found: row.found,
          entry: item ? { item, mediaItemId: item.id, currentAuthorStatus: statuses.find(s => s.id === item.id)?.status ?? null } : null,
          series: row.seriesCode ? { title: row.seriesTitle, href: `/archive?series=${encodeURIComponent(row.seriesCode)}` } : null,
        };
      }),
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
