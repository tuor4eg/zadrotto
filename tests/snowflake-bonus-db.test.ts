import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import postgres from "postgres";

const testUrl = process.env.QUIZ_TEST_DATABASE_URL;
test("snowflake: eligibility, concurrency, revival and scoring across quiz types", { skip: !testUrl, timeout: 120000 }, async () => {
  const schema = `quiz_${process.pid}_${Date.now()}`;
  const url = new URL(testUrl!);
  url.searchParams.set("options", `-c search_path=${schema},public`);
  const client = postgres(url.toString(), { max: 1, onnotice: () => {} });
  const previousUrl = process.env.DATABASE_URL;
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = "isolated-snowflake-quiz-test-secret";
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
    const { rollSnowflake } = await import("../src/db/queries/quiz-bonus");
    const [alice, bob, carol, dave] = (await client`insert into authors(code,name,access_profile_id)
      select 'snow-' || n, 'Игрок ' || n, ${profile.id} from generate_series(1,4) n returning id`).map(r => Number(r.id));
    const [media] = await client`select code from media_types where is_publicly_available order by id limit 1`;
    const ids = (await client`insert into media_items(code,title,media_type,publication_status)
      select 'snow-' || n, 'Запись ' || n, ${media.code}, 'published' from generate_series(1,3) n returning id`).map(r => Number(r.id));
    const draft = {
      question: "Угадайте запись", comment: null, imageObjectKey: null, answerMediaItemId: ids[0],
      mediaTypes: [media.code], startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 180000),
      attemptLimit: 10, enabled: true,
    };
    const win = (id: number) => rollSnowflake(id, () => 0.99);
    const join = async (id: number) => assert.equal((await service.joinActiveQuiz(id)).kind, "joined");
    const end = async (id: number) => {
      await client`update quizzes set ends_at=now()-interval '1 second' where id=${id}`;
    };
    const state = async (id: number) => {
      const row = await service.getActiveQuizParticipantState(id);
      assert.ok(row);
      return row;
    };
    const classic = await service.createQuiz({ ...draft, type: "classic", config: null });
    await join(alice);
    assert.notEqual((await win(alice)).effect, "bonus");
    await client`insert into seasonal_skin_settings(enabled,skin_id,starts_at,ends_at)
      values(true,'new-year',now()-interval '1 hour',now()+interval '1 hour')`;
    assert.notEqual((await win(bob)).effect, "bonus");
    assert.equal(await service.getActiveQuizParticipantState(bob), null);
    await join(bob);
    await join(carol);
    assert.notEqual((await rollSnowflake(alice, () => 0)).effect, "bonus");
    assert.notEqual((await win(alice)).effect, "bonus");
    const expireCooldown = () => client`update quiz_participants set bonus_last_roll_at=now()-interval '16 seconds'
      where quiz_id=${classic.id} and author_id=${alice}`;
    await expireCooldown();
    const rolls = await Promise.all([win(alice), win(alice)]);
    assert.deepEqual(rolls.filter(r => r.effect === "bonus"), [
      { effect: "bonus", quizId: classic.id, type: "classic", revived: false },
    ]);
    await expireCooldown();
    assert.notEqual((await win(alice)).effect, "bonus");
    assert.equal((await state(alice)).attemptsRemaining, 11);
    await service.checkQuizGuess(ids[0], alice);
    assert.equal((await state(alice)).awardedPoints, 11);
    assert.equal((await service.getAuthorQuizStatistics(alice)).firstTryCorrectCount, 1);
    await service.checkQuizGuess(ids[1], bob);
    assert.equal((await win(bob)).effect, "bonus");
    const aggregate = await service.getAdminQuizAggregates(classic.id);
    assert.equal(aggregate.answeredCount, 2);
    const page = await service.getAdminQuizParticipantPage({
      quizId: classic.id, requestedPage: 1, totalCount: aggregate.totalCount,
    });
    assert.equal(page.items.find(row => row.authorId === bob)?.usedAttempts, 1);
    assert.equal(page.items.find(row => row.authorId === alice)?.usedAttempts, 1);
    await service.checkQuizGuess(ids[0], bob);
    assert.equal((await state(bob)).awardedPoints, 10);
    assert.equal((await service.getAuthorQuizStatistics(bob)).firstTryCorrectCount, 0);
    await service.checkQuizGuess(ids[0], carol);
    assert.notEqual((await win(carol)).effect, "bonus");
    await join(dave);
    const [roll, answer] = await Promise.all([win(dave), service.checkQuizGuess(ids[0], dave)]);
    assert.equal(answer.kind, "result");
    const raced = await state(dave);
    assert.equal(raced.outcome, "correct");
    assert.equal(raced.awardedPoints, roll.effect === "bonus" ? 11 : 10);
    await end(classic.id);

    const short = await service.createQuiz({ ...draft, type: "classic", config: null, attemptLimit: 1 });
    await join(alice);
    await service.checkQuizGuess(ids[1], alice);
    assert.equal((await state(alice)).outcome, "exhausted");
    assert.deepEqual(await win(alice), { effect: "bonus", quizId: short.id, type: "classic", revived: true });
    const revived = await state(alice);
    assert.equal(revived.attemptsRemaining, 1);
    assert.equal(revived.outcome, null);
    assert.equal(revived.awardedPoints, null);
    await service.checkQuizGuess(ids[0], alice);
    const stats = await service.getAuthorQuizStatistics(alice);
    assert.equal(stats.totalPoints, 12);
    assert.equal(stats.firstTryCorrectCount, 1);
    await join(dave);
    await service.checkQuizGuess(ids[1], dave);
    assert.equal((await win(dave)).effect, "bonus");
    await service.checkQuizGuess(ids[1], dave);
    assert.equal((await state(dave)).outcome, "exhausted");
    assert.notEqual((await win(dave)).effect, "bonus");
    assert.equal(await service.resetQuizParticipant(short.id, dave), true);
    await join(dave);
    assert.equal((await state(dave)).bonusPoints, 0);
    await end(short.id);

    const mosaic = await service.createQuiz({
      ...draft, type: "mosaic", config: { seed: 42 }, question: null, imageObjectKey: `quizzes/${randomUUID()}.webp`,
    });
    const mosaicAnswer = async (id: number, titleId: number) => service.performMosaicQuizAction(mosaic.id, id, {
      type: "submitAnswer", titleId, actionId: randomUUID(), revision: (await state(id)).revision,
    });
    await join(alice);
    assert.equal((await win(alice)).effect, "bonus");
    assert.equal((await state(alice)).mosaic?.remainingPoints, 11);
    await mosaicAnswer(alice, ids[0]);
    assert.equal((await state(alice)).awardedPoints, 11);
    await join(bob);
    await service.performMosaicQuizAction(mosaic.id, bob, {
      type: "openCell", cellIndex: 0, actionId: randomUUID(), revision: 0,
    });
    for (let i = 0; i < 9; i++) await mosaicAnswer(bob, ids[1]);
    const exhausted = await state(bob);
    assert.equal(exhausted.outcome, "exhausted");
    assert.equal(exhausted.mosaic?.openedMask, 1);
    assert.equal(exhausted.mosaic?.wrongAnswers, 9);
    assert.deepEqual(await win(bob), { effect: "bonus", quizId: mosaic.id, type: "mosaic", revived: true });
    const restored = await state(bob);
    assert.deepEqual(restored.mosaic, { ...exhausted.mosaic, remainingPoints: 1 });
    assert.equal(restored.attemptsRemaining, 1);
    assert.equal(restored.completed, false);
    assert.equal(restored.awardedPoints, null);
    await mosaicAnswer(bob, ids[0]);
    assert.equal((await state(bob)).awardedPoints, 1);
    await join(carol);
    await end(mosaic.id);
    assert.notEqual((await win(carol)).effect, "bonus");

    const guess = await service.createQuiz({
      ...draft, type: "guess-all", config: { showTotal: true }, answerMediaItemId: 0, attemptLimit: ids.length,
      answerGroups: ids.map(id => ({ mediaItemIds: [id] })),
    });
    const { getQuizActionHandler } = await import("../src/lib/quizzes/action-handlers");
    const handler = getQuizActionHandler("guess-all")!;
    const find = async (id: number, titleId: number) => handler.execute(guess.id, id, {
      type: "submitAnswer", titleId, actionId: randomUUID(), revision: (await state(id)).revision,
    });
    for (const id of [alice, bob, carol]) {
      await join(id);
      if (id !== carol) await find(id, ids[0]);
      const before = await state(id);
      assert.equal(before.points, id === carol ? 0 : 1);
      assert.equal((await win(id)).effect, "bonus");
      const after = await state(id);
      assert.equal(after.points, before.points);
      assert.equal(after.attemptsRemaining, 0);
      assert.equal(after.awardedPoints, null);
    }
    await find(alice, ids[1]);
    await find(alice, ids[2]);
    const winner = await state(alice);
    assert.equal(winner.points, 3);
    assert.equal(winner.awardedPoints, 4);
    await end(guess.id);
    const { finalizeGuessAllBatch } = await import("../src/lib/quizzes/finalize");
    assert.equal((await finalizeGuessAllBatch()).length, 2);
    assert.equal((await finalizeGuessAllBatch()).length, 0);
    const leaderboard = await service.getQuizLeaderboard();
    for (const [id, score, total] of [[alice, 4, 27], [bob, 2, 13], [carol, 1, 11]]) {
      const participant = (await service.getQuizById(guess.id, id))?.participant;
      assert.equal(participant?.awardedPoints, score);
      assert.equal(participant?.points, score - 1);
      assert.equal((await service.getAuthorQuizStatistics(id)).totalPoints, total);
      assert.equal(leaderboard.find(row => row.authorId === id)?.totalPoints, total);
    }

    const hidden = await service.createQuiz({
      ...draft, type: "guess-all", config: { showTotal: false }, answerMediaItemId: 0, attemptLimit: ids.length,
      answerGroups: ids.map(id => ({ mediaItemIds: [id] })),
    });
    await join(alice);
    assert.equal((await win(alice)).effect, "bonus");
    const hiddenState = await state(alice);
    assert.equal(hiddenState.attemptLimit, 0);
    assert.equal(hiddenState.points, 0);
    assert.equal(hiddenState.bonusPoints, 1);
    assert.equal((await service.getQuizById(hidden.id, alice))?.participant?.attemptLimit, 0);
    assert.equal((await service.getAuthorQuizStatistics(alice)).totalPoints, 27);

    const { saveSeasonalSkinSettings, getSeasonalSkinSettings } = await import("../src/db/queries/seasonal-skins");
    const [admin] = await client`insert into admin_users(login,password_hash) values('editor','unused') returning id`;
    const settings = { enabled: true, skinId: "new-year", startsAt: null, endsAt: null };
    const postcards = { fireworks: 0, postcard: 100, bonus: 0, interval: 1 };
    await saveSeasonalSkinSettings(admin.id, { ...settings, snowflakeEffects: postcards });
    assert.deepEqual((await getSeasonalSkinSettings()).snowflakeEffects, postcards);
    assert.equal((await rollSnowflake(null, () => 0)).effect, "postcard");
    await join(bob);
    assert.equal((await win(bob)).effect, "postcard");
    await saveSeasonalSkinSettings(admin.id, { ...settings, snowflakeEffects: { ...postcards, postcard: 0, bonus: 100 } });
    assert.equal((await rollSnowflake(null, () => 0)).effect, "fireworks");
    assert.equal((await rollSnowflake(bob, () => 0)).effect, "bonus");
    assert.equal((await win(bob)).effect, "fireworks");
  } finally {
    await closeApp?.();
    await client.unsafe(`drop schema if exists ${schema}, ${schema}_wikidata cascade`);
    await client.end({ timeout: 2 });
    if (previousUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousUrl;
    if (previousSecret === undefined) delete process.env.ADMIN_SESSION_SECRET; else process.env.ADMIN_SESSION_SECRET = previousSecret;
  }
});
