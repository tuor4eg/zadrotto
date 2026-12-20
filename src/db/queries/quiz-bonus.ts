import { randomInt } from "node:crypto";
import { and, asc, eq, gt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { quizParticipants, quizzes, seasonalSkinSettings } from "@/db/schema";
import { resolveSkinState } from "@/lib/seasonal-skins/model";
import { chooseEffect, type SnowflakeResult } from "@/lib/seasonal-skins/snowflake";

const ROLL_INTERVAL_MS = 15_000;
export function secureRandom() {
  return randomInt(1_000_000) / 1_000_000;
}

export async function rollSnowflake(authorId: number | null, random = secureRandom): Promise<SnowflakeResult> {
  return db.transaction(async (tx): Promise<SnowflakeResult> => {
    const [skin] = await tx.select().from(seasonalSkinSettings)
      .where(eq(seasonalSkinSettings.id, 1)).for("share");
    const settings = skin?.snowflakeEffects ?? undefined;
    const decorative = () => ({ effect: chooseEffect(random(), false, settings) });
    if (!authorId || settings?.bonus === 0 || !skin || resolveSkinState(skin, new Date()).activeSkinId !== "new-year") return decorative();

    // Same lock order as quiz answers. A catch never joins a quiz on the user's behalf.
    const [quiz] = await tx.select({ id: quizzes.id, type: quizzes.type, endsAt: quizzes.endsAt })
      .from(quizzes).where(and(eq(quizzes.enabled, true), lte(quizzes.startsAt, sql`now()`), gt(quizzes.endsAt, sql`now()`)))
      .orderBy(asc(quizzes.endsAt), asc(quizzes.id)).limit(1).for("share");
    if (!quiz) return decorative();
    const key = and(eq(quizParticipants.quizId, quiz.id), eq(quizParticipants.authorId, authorId));
    const [participant] = await tx.select().from(quizParticipants).where(key).for("update");
    const now = new Date();
    if (!participant || participant.bonusPoints || (participant.outcome && participant.outcome !== "exhausted") ||
        now >= quiz.endsAt || resolveSkinState(skin, now).activeSkinId !== "new-year" ||
        (participant.bonusLastRollAt && now.getTime() - participant.bonusLastRollAt.getTime() < ROLL_INTERVAL_MS)) {
      return decorative();
    }

    const effect = chooseEffect(random(), true, settings);
    if (effect !== "bonus") {
      await tx.update(quizParticipants).set({ bonusLastRollAt: now }).where(key);
      return { effect };
    }
    const state = participant.mechanicState;
    const attemptsRemaining = participant.attemptsRemaining + (quiz.type === "guess-all" ? 0 : 1);
    if (quiz.type === "mosaic" && (!state || !("openedMask" in state))) throw new Error("missing-mosaic-state");
    await tx.update(quizParticipants).set({
      bonusPoints: 1, bonusReceivedAt: now, bonusLastRollAt: now,
      attemptsRemaining, revision: participant.revision + 1,
      mechanicState: state && "openedMask" in state ? { ...state, remainingPoints: attemptsRemaining } : state,
      outcome: null, completedAt: null, awardedPoints: null,
    }).where(key);
    return { effect, quizId: quiz.id, type: quiz.type, revived: participant.outcome === "exhausted" };
  });
}
