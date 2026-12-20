import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import postgres from "postgres";

const testUrl = process.env.QUIZ_TEST_DATABASE_URL;
test("guess-all: races, cooldown, atomic scoring and domain events", { skip: !testUrl, timeout: 120000 }, async () => {
  const schema = `quiz_${process.pid}_${Date.now()}`;
  const url = new URL(testUrl!);
  url.searchParams.set("options", `-c search_path=${schema},public`);
  const client = postgres(url.toString(), { max: 1, onnotice: () => {} });
  const previousUrl = process.env.DATABASE_URL;
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = "isolated-guess-all-quiz-test-secret";
  let closeApp: (() => Promise<void>) | undefined;
  try {
    await client.unsafe(`create schema ${schema}`);
    for (const name of (await readdir("drizzle")).filter(name => /^\d+.*\.sql$/.test(name)).sort()) {
      const migration = (await readFile(`drizzle/${name}`, "utf8")).replaceAll('"wikidata"', `"${schema}_wikidata"`).replaceAll('"public".', `"${schema}".`).replaceAll(/\bpublic\./g, `${schema}.`);
      await client.begin(async tx => { await tx.unsafe(migration); });
    }
    process.env.DATABASE_URL = url.toString();
    const service = await import("../src/db/queries/quizzes");
    const { getDbClient } = await import("../src/db");
    closeApp = () => getDbClient().end({ timeout: 2 });
    const [profile] = await client`insert into author_access_profiles(code,name) values('quiz-test','Quiz test') returning id`;
    const [author] = await client`insert into authors(code,name,access_profile_id) values('quiz-test','Quiz test',${profile.id}) returning id`;
    const { getQuizActionHandler } = await import("../src/lib/quizzes/action-handlers");
    const handler = getQuizActionHandler("guess-all")!;
    const [first, second] = await client`select code from media_types where is_publicly_available=true order by id limit 2`;
    const entries = await client`insert into media_items(code,title,media_type,publication_status)
      select 'guess-' || n, 'Запись ' || n, case when n=4 then ${second.code}::text else ${first.code}::text end, 'published'
      from generate_series(1,5) n returning id`;
    const ids = entries.map(row => Number(row.id));
    const [root] = await client`insert into franchises(code,title,publication_status) values ('root','Серия','published') returning id`;
    const [child] = await client`insert into franchises(code,title,parent_id,publication_status) values ('child','Подсерия',${root.id},'published') returning id`;
    await client`insert into media_item_franchises(media_item_id,franchise_id) values (${ids[3]},${child.id})`;
    const seriesId = Number(root.id);
    const draft: Parameters<typeof service.createQuiz>[0] = {
      type: "guess-all", config: { showTotal: false }, question: "Угадайте все", comment: "Победа!",
      answerMediaItemId: 0, imageObjectKey: null, mediaTypes: [first.code, second.code],
      answerGroups: [{ mediaItemIds: ids.slice(0, 2) }, { mediaItemIds: [ids[2]] }, { seriesId }],
      startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 60000), attemptLimit: 3, enabled: true,
    };
    const manual = draft.answerGroups!.slice(0, 2);
    await assert.rejects(service.createQuiz({ ...draft, answerGroups: [...manual, { seriesId, includeDescendants: false }] }), /№3/);
    await assert.rejects(service.createQuiz({ ...draft, mediaTypes: [first.code] }), /№3/);
    const quiz = await service.createQuiz(draft);
    const { getAdminAnswerGroups } = await import("../src/db/queries/quiz-answer-groups");
    await client`insert into media_item_franchises(media_item_id,franchise_id) values (${ids[2]},${root.id})`;
    await assert.rejects(service.updateQuiz(quiz.id, draft), /Запись 3.*№2 и №3/);
    await service.updateQuiz(quiz.id, { ...draft, answerGroups: undefined, comment: "Новый комментарий" });
    assert.deepEqual((await getAdminAnswerGroups(quiz.id)).map(g => g.items.map(i => i.id)), [ids.slice(0, 2), [ids[2]], [ids[3]]]);
    assert.equal((await service.getAdminQuizzes({ searchQuery: "Запись 3" })).items[0]?.id,quiz.id);
    assert.equal((await service.getAdminQuizById(quiz.id))?.type, "guess-all");
    assert.equal((await service.getActiveQuiz())?.attemptLimit,0);
    const submit = (revision: number, titleId: number, actionId = randomUUID()) =>
      handler.execute(quiz.id, author.id, { type: "submitAnswer", titleId, actionId, revision });
    assert.equal((await submit(0, ids[0])).kind, "not-participant");
    await service.joinActiveQuiz(author.id);
    await assert.rejects(service.updateQuiz(quiz.id, draft), /answer-configuration-locked/);
    assert.equal((await handler.execute(quiz.id, author.id, { type: "openCell", cellIndex: 0, revision: 0, actionId: randomUUID() })).kind, "invalid-action");
    assert.equal((await submit(0, -1)).kind, "invalid-action");
    const check = async (response: ReturnType<typeof submit>, feedback: string, points: number) => {
      const result = await response;
      assert.ok(result.kind === "result" && "feedback" in result);
      assert.equal(result.feedback, feedback);
      assert.equal(result.participant.points, points);
      assert.equal(result.participant.attemptLimit, 0);
      assert.equal(result.participant.awardedPoints, points === 3 ? 3 : null);
      assert.equal(result.comment, points === 3 ? "Новый комментарий" : null);
      return result.participant;
    };
    const race = await Promise.all([submit(0, ids[0]), submit(0, ids[1])]);
    assert.deepEqual(race.map(r => r.kind).sort(), ["conflict", "result"]);
    const firstError = randomUUID();
    await check(submit(1, ids[4], firstError), "wrong", 1);
    await check(submit(1, ids[4], firstError), "replay", 1);
    await check(submit(2, ids[1]), "duplicate", 1);
    await check(submit(2, ids[4]), "wrong", 1);
    const locked = await check(submit(3, ids[4]), "wrong", 1);
    const seconds = (Date.parse(locked.lockedUntil!) - Date.now()) / 1000;
    assert.ok(seconds > 25 && seconds <= 30);
    await check(submit(4, ids[2]), "locked", 1);
    await client`update quiz_participants set mechanic_state=jsonb_set(mechanic_state,'{lockedUntil}',to_jsonb(now()-interval '1 second')) where quiz_id=${quiz.id}`;
    await check(submit(4, ids[4]), "wrong", 1);
    await check(submit(5, ids[4]), "wrong", 1);
    await check(submit(6, ids[2]), "found", 2);
    const afterSuccess = await check(submit(7, ids[4]), "wrong", 2);
    assert.equal(afterSuccess.lockedUntil, null);

    // Reject the last event to verify that both the answer and first event roll back.
    await client`alter table domain_events add constraint reject_completion check (type <> 'quiz.completed')`;
    const finishId = randomUUID();
    const finish = () => submit(8, ids[3], finishId);
    await assert.rejects(finish(), (error: Error) => String(error.cause).includes("reject_completion"));
    await client`alter table domain_events drop constraint reject_completion`;
    const finished = await Promise.all([finish(), finish()]);
    assert.deepEqual(finished.map(r => "feedback" in r && r.feedback).sort(), ["found", "replay"]);
    const won = await check(finish(), "replay", 3);
    assert.equal(won.completed, true);
    assert.equal((await submit(9, ids[4])).kind, "completed");
    const events = await client`select type, payload->>'mediaType' as media from domain_events where aggregate_id=${`${quiz.id}:${author.id}`}`;
    assert.equal(events.filter(row => row.type === "quiz.completed").length, 1);
    assert.deepEqual(events.filter(row => row.type === "quiz.answer.found").map(row => row.media).sort(), [first.code, second.code].sort());
    const { getGuessAllAnswers } = await import("../src/db/queries/guess-all-answers");
    assert.equal((await getGuessAllAnswers(quiz.id, author.id, 0))?.comment, "Новый комментарий");
    assert.equal((await service.getQuizLeaderboard()).length, 0);
    assert.equal((await service.getQuizById(quiz.id,author.id))?.quiz.attemptLimit,0);
    const { getAchievementMechanic } = await import("../src/lib/achievements/catalog");
    const { db } = await import("../src/db");
    await service.resetQuizParticipant(quiz.id, author.id);
    assert.equal((await client`select 1 from quiz_participant_answers where quiz_id=${quiz.id}`).length, 0);
    await service.joinActiveQuiz(author.id);
    await check(submit(0,ids[1]), "found", 1);
    const hidden = await getGuessAllAnswers(quiz.id, author.id, 0);
    assert.equal(hidden?.comment,null);
    assert.equal(hidden?.items.length,1);
    assert.equal(hidden?.items[0].entry?.mediaItemId,ids[1]);
    assert.equal(hidden?.hasMore,false);
    assert.equal(hidden?.revealed,false);
    for (const code of ["quiz.win.count", "quiz.correct.count"]) {
      const progress = await db.transaction(tx => getAchievementMechanic(code)!.evaluateBatch({
        tx, authorIds:[author.id], instances: [
          { achievementId:1, params:{} },
          ...(code === "quiz.correct.count" ? [{achievementId:2, params:{mediaType:first.code}}, {achievementId:3, params:{mediaType:second.code}}] : []),
        ],
      }));
      assert.deepEqual(progress.map(p=>[p.achievementId,p.value]), code === "quiz.win.count" ? [[1,1]] : [[1,1],[2,1]]);
    }
    await client`update quizzes set ends_at=now()-interval '1 second' where id=${quiz.id}`;
    const { finalizeGuessAllBatch } = await import("../src/lib/quizzes/finalize");
    assert.equal((await finalizeGuessAllBatch()).length,1);
    assert.equal((await finalizeGuessAllBatch()).length,0);
    assert.equal((await service.getQuizLeaderboard())[0].totalPoints,1);
    assert.equal((await service.getAuthorQuizStatistics(author.id)).totalPoints,1);
    const revealed = await getGuessAllAnswers(quiz.id, author.id, 0);
    assert.equal(revealed?.revealed,true);
    assert.deepEqual(revealed?.items.map(i=>i.found),[true,false,false]);
    assert.deepEqual(revealed?.items.map(i=>i.entry?.mediaItemId),[ids[1],ids[2],undefined]);
    assert.equal(revealed?.items[2].series?.href,"/archive?series=root");
    const more = await client`insert into media_items(code,title,media_type,publication_status)
      select 'guess-more-' || n, 'Запись ' || n, ${first.code}, 'published'
      from generate_series(1,21) n returning id`;
    const large = await service.createQuiz({ ...draft, config: {showTotal:true}, attemptLimit:more.length,
      answerGroups:more.map(entry=>({mediaItemIds:[entry.id]})) });
    const joined = await service.joinActiveQuiz(author.id);
    assert.ok(joined.kind === "joined" && joined.participant?.attemptLimit === 21);
    for (const [revision, entry] of more.entries()) {
      const result = await handler.execute(large.id,author.id,{type:"submitAnswer",titleId:entry.id,revision,actionId:randomUUID()});
      assert.ok(result.kind === "result" && result.participant.points === revision + 1);
    }
    const page = await getGuessAllAnswers(large.id,author.id,0);
    assert.equal(page?.items.length,20);
    assert.equal(page?.hasMore,true);
    assert.equal((await getGuessAllAnswers(large.id,author.id,20))?.items.length,1);
    assert.equal((await service.getQuizLeaderboard())[0].totalPoints,22);
    assert.equal((await service.getAuthorQuizStatistics(author.id)).currentCorrectStreak,1);
  } finally {
    await closeApp?.();
    await client.unsafe(`drop schema if exists ${schema}, ${schema}_wikidata cascade`);
    await client.end({ timeout: 2 });
    if (previousUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousUrl;
    if (previousSecret === undefined) delete process.env.ADMIN_SESSION_SECRET; else process.env.ADMIN_SESSION_SECRET = previousSecret;
  }
});
