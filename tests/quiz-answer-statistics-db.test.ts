import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuizDetailSidebar } from "../src/components/quizzes/quiz-detail-sidebar";

const databaseUrl = process.env.QUIZ_ANALYTICS_TEST_DATABASE_URL;
test("quiz averages, accuracy and participant points require a submitted answer", { skip: !databaseUrl }, async t => {
  const schema = `quiz_answer_stats_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(databaseUrl!); url.searchParams.set("options", `-c search_path=${schema},public`);
  const client = postgres(url.toString(), { max: 1, onnotice() {} });
  const previous = process.env.DATABASE_URL;
  let appDb: typeof import("../src/db") | undefined;
  try {
    await client.unsafe(`create schema ${schema}`);
    await client.unsafe(`
      create table authors(id integer primary key,name text,avatar_object_key text);
      insert into authors(id,name) select g,'Игрок '||g from generate_series(1,5) g;
      create table quizzes(id integer primary key,type text,attempt_limit integer,starts_at timestamptz);
      insert into quizzes values(1,'classic',3,'2026-01-01'),(2,'mosaic',10,'2026-01-01'),(3,'classic',3,'2026-01-01'),(4,'classic',3,'2026-01-01');
      create table quiz_participants(quiz_id integer,author_id integer,attempts_remaining integer,mechanic_state jsonb,
        awarded_points integer,bonus_points integer not null default 0,outcome text,completed_at timestamptz,joined_at timestamptz default '2026-01-01',
        primary key(quiz_id,author_id));
      insert into quiz_participants(quiz_id,author_id,attempts_remaining,mechanic_state,awarded_points,outcome,completed_at) values
        (1,1,3,null,null,null,null),(1,2,2,null,null,null,null),(1,3,3,null,3,'correct','2026-01-01T00:01:00Z'),
        (2,1,10,'{"wrongAnswers":0}',null,null,null),
        (2,2,5,'{"wrongAnswers":0}',null,null,null),
        (2,3,0,'{"wrongAnswers":0}',0,'exhausted','2026-01-01T00:02:00Z'),
        (2,4,7,'{"wrongAnswers":1}',null,null,null),
        (2,5,8,'{"wrongAnswers":0}',8,'correct','2026-01-01T00:01:00Z'),
        (3,1,3,null,null,null,null),
        (4,1,2,null,null,'correct','2026-01-01T00:01:00Z');
    `);
    process.env.DATABASE_URL = url.toString(); appDb = await import("../src/db");
    const { getAdminQuizAggregates, getAdminQuizParticipantPage } = await import("../src/db/queries/quizzes");
    await t.test("classic entry does not dilute average or accuracy, but one wrong answer contributes zero", async () => {
      const statistics = await getAdminQuizAggregates(1);
      assert.equal(statistics.totalCount,3); assert.equal(statistics.answeredCount,2);
      assert.equal(statistics.correctCount,1); assert.equal(statistics.averagePoints,1.5);
      const participants = await getAdminQuizParticipantPage({ quizId: 1, requestedPage: 1, totalCount: statistics.totalCount });
      assert.deepEqual(Object.fromEntries(participants.items.map(row => [row.authorId,row.points])), { 1: null, 2: 0, 3: 3 });
      const html = renderToStaticMarkup(createElement(QuizDetailSidebar, { quizId: 1, statistics, participants }));
      assert.match(html, /50%/); assert.doesNotMatch(html, /33%/);
      assert.match(html, /text-center font-semibold tabular-nums">—<\/td>/);
      assert.match(html, /text-center font-semibold tabular-nums">0<\/td>/);
    });
    await t.test("mosaic cells and exhaustion without guesses are not answers", async () => {
      const statistics = await getAdminQuizAggregates(2);
      assert.equal(statistics.totalCount,5); assert.equal(statistics.answeredCount,2);
      assert.equal(statistics.correctCount,1); assert.equal(statistics.averagePoints,4);
      const participants = await getAdminQuizParticipantPage({ quizId: 2, requestedPage: 1, totalCount: statistics.totalCount });
      assert.deepEqual(Object.fromEntries(participants.items.map(row => [row.authorId,row.points])), { 1:null, 2:null, 3:null, 4:0, 5:8 });
      assert.match(renderToStaticMarkup(createElement(QuizDetailSidebar, { quizId: 2, statistics, participants })), /50%/);
    });
    await t.test("no submitted answers yields unknown average and accuracy", async () => {
      const statistics = await getAdminQuizAggregates(3);
      assert.equal(statistics.totalCount,1); assert.equal(statistics.answeredCount,0); assert.equal(statistics.averagePoints,null);
      const participants = await getAdminQuizParticipantPage({ quizId: 3, requestedPage: 1, totalCount: 1 });
      const html = renderToStaticMarkup(createElement(QuizDetailSidebar, { quizId: 3, statistics, participants }));
      assert.doesNotMatch(html, /0%/);
      assert.equal(participants.items[0].points,null);
      const empty = await getAdminQuizAggregates(99);
      assert.equal(empty.totalCount,0); assert.equal(empty.answeredCount,0); assert.equal(empty.averagePoints,null);
    });
    await t.test("legacy correct results with no stored award agree with participant points", async () => {
      const statistics = await getAdminQuizAggregates(4);
      const participants = await getAdminQuizParticipantPage({ quizId: 4, requestedPage: 1, totalCount: 1 });
      assert.equal(statistics.averagePoints,2); assert.equal(participants.items[0].points,2);
    });
  } finally {
    if (appDb) await appDb.getDbClient().end({ timeout: 2 });
    if (previous === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previous;
    await client.unsafe(`drop schema if exists ${schema} cascade`); await client.end();
  }
});
