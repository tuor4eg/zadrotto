import { sql } from "drizzle-orm";
import { withSnapshotJobGuard, type SnapshotJobGuard } from "@/db/queries/provider-snapshots";
import { appendDomainEvents } from "@/lib/domain-events/persistence";

export async function finalizeGuessAllBatch(guard?: SnapshotJobGuard) {
  return withSnapshotJobGuard(guard, async tx => {
    const results = await tx.execute<{ quizId: number; authorId: number }>(sql`
      with due as (
        select p.quiz_id, p.author_id, q.ends_at
        from quizzes q join quiz_participants p on p.quiz_id=q.id
        where q.type='guess-all' and q.enabled and q.ends_at <= now() and p.outcome is null and p.mechanic_state ? 'points'
        order by q.ends_at, q.id, p.author_id limit 100
        for share of q skip locked for update of p skip locked
      )
      update quiz_participants p set outcome='partial', completed_at=due.ends_at,
        awarded_points=(p.mechanic_state->>'points')::int + p.bonus_points, revision=p.revision+1
      from due where p.quiz_id=due.quiz_id and p.author_id=due.author_id and p.outcome is null
      returning p.quiz_id as "quizId", p.author_id as "authorId"
    `);
    const events = await appendDomainEvents(tx, results.map(({ quizId, authorId }) => ({
      actorAuthorId: null, aggregateType: "quiz-participant", aggregateId: `${quizId}:${authorId}`,
      type: "quiz.completed" as const, payload: { quizId, authorId, outcome: "partial" as const },
    })));
    return events.map(event => event.id);
  });
}
