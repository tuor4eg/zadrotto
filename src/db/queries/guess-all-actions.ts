import { and, eq, gt, lte, sql } from "drizzle-orm";
import { mediaItems, mediaTypes, quizAnswerOptions, quizMediaTypes, quizParticipantAnswers, quizParticipants, quizzes } from "@/db/schema";
import { runInDomainEventTransaction } from "@/db/transaction";
import { PUBLISHED_PUBLICATION_STATUS } from "@/lib/media/publication-status";
import type { GuessAllState } from "@/lib/quizzes/mechanics";
import { isQuizMediaTypeAllowed } from "@/lib/quizzes/model";
import { mapParticipantState } from "./quizzes";

type Command = { type: "submitAnswer"; titleId: number; revision: number; actionId: string };
type Feedback = "found" | "duplicate" | "wrong" | "locked" | "replay";

export async function performGuessAllAction(quizId: number, authorId: number, command: Command) {
  return runInDomainEventTransaction(async (tx, appendEvent) => {
    const [quiz] = await tx.select().from(quizzes).where(and(
      eq(quizzes.id, quizId), eq(quizzes.type, "guess-all"), eq(quizzes.enabled, true),
      lte(quizzes.startsAt, sql`now()`), gt(quizzes.endsAt, sql`now()`),
    )).for("share");
    if (!quiz) return { kind: "missing" as const };
    const key = and(eq(quizParticipants.quizId, quizId), eq(quizParticipants.authorId, authorId));
    const [participant] = await tx.select().from(quizParticipants).where(key).for("update");
    if (!participant) return { kind: "not-participant" as const };
    const state = participant.mechanicState;
    if (!state || !("points" in state)) throw new Error("missing-guess-all-state");
    const now = new Date();
    if (now >= quiz.endsAt) return { kind: "missing" as const };

    const attemptLimit = quiz.config && "showTotal" in quiz.config && quiz.config.showTotal ? quiz.attemptLimit : 0;
    const project = (row: typeof participant) => mapParticipantState({ ...row, type: "guess-all", attemptLimit });
    const result = (feedback: Feedback, row = participant) => ({
      kind: "result" as const, feedback, correct: feedback === "found",
      participant: project(row), comment: row.outcome === "correct" ? quiz.comment : null,
    });
    if (state.processedActions.includes(command.actionId)) return result("replay");
    if (participant.revision !== command.revision) return { kind: "conflict" as const, participant: project(participant) };
    if (participant.outcome) return { kind: "completed" as const, participant: project(participant) };
    if (state.lockedUntil && Date.parse(state.lockedUntil) > now.getTime()) return result("locked");

    const [title] = await tx.select({ mediaType: mediaItems.mediaType, groupId: quizAnswerOptions.groupId })
      .from(mediaItems)
      .innerJoin(mediaTypes, eq(mediaTypes.code, mediaItems.mediaType))
      .leftJoin(quizAnswerOptions, and(eq(quizAnswerOptions.quizId, quizId), eq(quizAnswerOptions.mediaItemId, mediaItems.id)))
      .where(and(eq(mediaItems.id, command.titleId), eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS), eq(mediaTypes.isPubliclyAvailable, true)));
    if (!title) return { kind: "title-missing" as const };
    const types = await tx.select({ mediaType: quizMediaTypes.mediaType }).from(quizMediaTypes).where(eq(quizMediaTypes.quizId, quizId));
    if (!isQuizMediaTypeAllowed(types.map(item => item.mediaType), title.mediaType)) return { kind: "invalid-type" as const };

    const next: GuessAllState = {
      ...state, lockedUntil: null, consecutiveErrors: 0,
      processedActions: [...state.processedActions, command.actionId].slice(-20),
    };
    const aggregate = { actorAuthorId: authorId, aggregateId: `${quizId}:${authorId}`, aggregateType: "quiz-participant" as const };
    if (title.groupId !== null) {
      const [answer] = await tx.insert(quizParticipantAnswers).values({
        quizId, authorId, groupId: title.groupId, mediaItemId: command.titleId, guessedAt: now,
      }).onConflictDoNothing().returning({ groupId: quizParticipantAnswers.groupId });
      if (!answer) return result("duplicate");
      next.points++;
      if (!state.foundTypes.includes(title.mediaType)) {
        next.foundTypes = [...state.foundTypes, title.mediaType];
        await appendEvent({ ...aggregate, type: "quiz.answer.found", payload: { authorId, quizId, mediaType: title.mediaType } });
      }
    } else {
      next.wrongAnswers++;
      next.consecutiveErrors = state.lockedUntil ? 1 : state.consecutiveErrors + 1;
      if (next.consecutiveErrors >= 3) next.lockedUntil = new Date(now.getTime() + 30_000).toISOString();
    }

    const won = next.points === quiz.attemptLimit;
    const [updated] = await tx.update(quizParticipants).set({
      mechanicState: next, revision: participant.revision + 1, attemptsRemaining: 0,
      outcome: won ? "correct" : null, awardedPoints: won ? next.points + participant.bonusPoints : null, completedAt: won ? now : null,
    }).where(key).returning();
    if (won) await appendEvent({ ...aggregate, type: "quiz.completed", payload: { authorId, outcome: "correct", quizId } });
    return result(title.groupId === null ? "wrong" : "found", updated);
  });
}
