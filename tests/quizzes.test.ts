import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { calculateAuthorQuizStatistics, calculateQuizPoints, formatQuizTimeRemaining, getQuizState, isQuizMediaTypeAllowed } from "../src/lib/quizzes/model";
import { formatAdminQuizDateTime, formatMoscowDateTimeLocal, getDefaultQuizPeriod, parseMoscowDateTimeLocal } from "../src/lib/quizzes/admin-time";

describe("quizzes", () => {
  it("keeps classic quiz participation on the quiz and exposes the shared answer search", () => {
    const panel = readFileSync("src/components/quizzes/active-quiz-panel.tsx", "utf8");
    assert.match(panel, /quiz\.type !== "mosaic" && participant && !participant\.completed && !finished[\s\S]*<QuizInlineAnswer/);
    assert.match(panel, /stayOnQuiz=\{!participant\} idleLabel="Начать игру"/);
    assert.doesNotMatch(panel, /lg:grid-rows|lg:absolute lg:inset-0/);
  });
  it("anchors answer results below the input without scroll-dependent coordinates", () => {
    const picker = readFileSync("src/components/quizzes/quiz-answer-picker.tsx", "utf8");
    assert.match(picker, /<div className="relative">[\s\S]*<Input[\s\S]*className="absolute inset-x-0 top-full/);
    assert.doesNotMatch(picker, /createPortal|getBoundingClientRect|dropdownPosition/);
    for (const path of ["src/components/quizzes/quiz-modal.tsx", "src/app/quizzes/[id]/page.tsx"]) {
      assert.match(readFileSync(path, "utf8"), /archive-panel-overflow-visible/);
    }
  });
  it("converts admin quiz dates between Moscow time and UTC", () => {
    assert.equal(
      parseMoscowDateTimeLocal("2026-08-24T12:00").toISOString(),
      "2026-08-24T09:00:00.000Z",
    );
    assert.equal(
      formatMoscowDateTimeLocal(new Date("2026-08-24T09:00:00.000Z")),
      "2026-08-24T12:00",
    );
    assert.equal(Number.isNaN(parseMoscowDateTimeLocal("24.08.2026 12:00").getTime()), true);
  });
  it("shows quiz list dates in Moscow time", () => {
    assert.equal(
      formatAdminQuizDateTime(new Date("2026-08-24T09:00:00.000Z")),
      "24 авг. 2026 г., 12:00",
    );
  });
  it("defaults a new quiz to 22:00 today through 22:00 tomorrow in Moscow", () => {
    assert.deepEqual(getDefaultQuizPeriod(new Date("2026-08-24T08:59:59.000Z")), {
      startsAt: new Date("2026-08-24T19:00:00.000Z"),
      endsAt: new Date("2026-08-25T19:00:00.000Z"),
    });
    assert.deepEqual(getDefaultQuizPeriod(new Date("2026-08-24T20:59:59.000Z")), {
      startsAt: new Date("2026-08-24T19:00:00.000Z"),
      endsAt: new Date("2026-08-25T19:00:00.000Z"),
    });
    assert.deepEqual(getDefaultQuizPeriod(new Date("2026-08-31T21:00:00.000Z")), {
      startsAt: new Date("2026-09-01T19:00:00.000Z"),
      endsAt: new Date("2026-09-02T19:00:00.000Z"),
    });
  });
  it("uses the shared date and time picker in the admin quiz form", () => {
    const form = readFileSync("src/app/admin/(protected)/quizzes/quiz-form.tsx", "utf8");
    const picker = readFileSync("src/components/ui/date-time-picker.tsx", "utf8");

    assert.match(form, /<DateTimePicker[\s\S]*name="startsAt"[\s\S]*name="endsAt"/);
    assert.match(picker, /placeholder="ГГГГ\/ММ\/ДД"/);
    assert.match(picker, /pattern="\[0-9\]\{4\}\/\[0-9\]\{2\}\/\[0-9\]\{2\}"/);
    assert.match(picker, /nativeDateInputRef\.current\?\.showPicker\(\)/);
    assert.match(picker, /nativeTimeInputRef\.current\?\.showPicker\(\)/);
    assert.match(picker, /hover:bg-stone-100 hover:text-stone-950/g);
    assert.match(picker, /name=\{name\} type="hidden" value=\{value\}/);
  });
  it("computes state with an exclusive end boundary", () => {
    const now = new Date("2026-08-16T12:00:00Z");
    assert.equal(getQuizState({ enabled: false, startsAt: now, endsAt: new Date(now.getTime() + 1) }, now), "disabled");
    assert.equal(getQuizState({ enabled: true, startsAt: new Date(now.getTime() + 1), endsAt: new Date(now.getTime() + 2) }, now), "scheduled");
    assert.equal(getQuizState({ enabled: true, startsAt: now, endsAt: new Date(now.getTime() + 1) }, now), "active");
    assert.equal(getQuizState({ enabled: true, startsAt: new Date(now.getTime() - 1), endsAt: now }, now), "finished");
  });
  it("formats the remaining time using the two nearest units", () => {
    const now = new Date("2026-08-22T10:00:00.000Z");
    assert.equal(
      formatQuizTimeRemaining(new Date("2026-08-24T11:02:00.000Z"), now),
      "Осталось 2 д 1 ч",
    );
    assert.equal(
      formatQuizTimeRemaining(new Date("2026-08-22T10:00:01.000Z"), now),
      "Осталось 1 с",
    );
    assert.equal(
      formatQuizTimeRemaining(new Date("2026-08-22T15:00:00.000Z"), now),
      "Осталось 5 ч 0 м",
    );
    assert.equal(
      formatQuizTimeRemaining(new Date("2026-08-23T10:05:00.000Z"), now),
      "Осталось 1 д 0 ч",
    );
    assert.equal(
      formatQuizTimeRemaining(new Date("2026-08-22T10:05:07.000Z"), now),
      "Осталось 5 м 7 с",
    );
    assert.equal(
      formatQuizTimeRemaining(now, now),
      "Осталось 0 с",
    );
  });
  it("treats an empty media type selection as any type", () => {
    assert.equal(isQuizMediaTypeAllowed([], "film"), true);
    assert.equal(isQuizMediaTypeAllowed(["book"], "book"), true);
    assert.equal(isQuizMediaTypeAllowed(["book"], "film"), false);
  });
  it("awards remaining attempts including the successful attempt for any quiz limit", () => {
    for (const limit of [1, 3, 10]) {
      for (let remaining = limit; remaining >= 1; remaining -= 1) {
        assert.equal(calculateQuizPoints({ outcome: "correct", attemptsRemaining: remaining }), remaining);
        assert.equal(calculateQuizPoints({ outcome: null, attemptsRemaining: remaining }), 0);
      }
      assert.equal(calculateQuizPoints({ outcome: "exhausted", attemptsRemaining: 0 }), 0);
    }
  });
  it("recalculates historical points from saved attempts without accumulating a balance", () => {
    const rows = [
      { outcome: "correct" as const, attemptsRemaining: 10, attemptLimit: 10, durationSeconds: 5 },
      { outcome: "correct" as const, attemptsRemaining: 1, attemptLimit: 1, durationSeconds: 15 },
      { outcome: "correct" as const, attemptsRemaining: 2, attemptLimit: 3, durationSeconds: 20 },
      { outcome: "exhausted" as const, attemptsRemaining: 0, attemptLimit: 10, durationSeconds: 30 },
    ];
    assert.equal(calculateAuthorQuizStatistics(rows).totalPoints, 13);
    assert.deepEqual(calculateAuthorQuizStatistics(rows), calculateAuthorQuizStatistics(rows));
  });
  it("calculates completed quiz statistics in chronological input order", () => {
    assert.deepEqual(calculateAuthorQuizStatistics([
      { outcome: "correct", attemptsRemaining: 3, attemptLimit: 3, durationSeconds: 25 },
      { outcome: "correct", attemptsRemaining: 1, attemptLimit: 3, durationSeconds: 40 },
      { outcome: "exhausted", attemptsRemaining: 0, attemptLimit: 3, durationSeconds: 65 },
      { outcome: "correct", attemptsRemaining: 2, attemptLimit: 3, durationSeconds: 10 },
    ]), {
      playedCount: 4,
      correctCount: 3,
      accuracyPercent: 75,
      firstTryCorrectCount: 1,
      currentCorrectStreak: 1,
      bestCorrectStreak: 2,
      totalPoints: 6,
      totalTimeSeconds: 140,
    });
    assert.deepEqual(calculateAuthorQuizStatistics([]), {
      playedCount: 0,
      correctCount: 0,
      accuracyPercent: 0,
      firstTryCorrectCount: 0,
      currentCorrectStreak: 0,
      bestCorrectStreak: 0,
      totalPoints: 0,
      totalTimeSeconds: 0,
    });
  });
  it("warns that deleting a quiz removes its complete play history", () => {
    const page = readFileSync("src/app/admin/(protected)/quizzes/page.tsx", "utf8");

    assert.match(page, /Удалить квиз вместе со всей историей\?/);
    assert.match(page, /изображение, список участников и все их результаты будут удалены без возможности восстановления/);
    assert.match(page, /личную статистику, общее время, серии, таблицу лидеров и архив квизов/);
    assert.match(page, /Запись с правильным ответом и уже выданные ачивки останутся/);
    assert.match(page, /confirmLabel="Удалить квиз и результаты"/);
  });
  it("supports searching, filtering and paginating the admin quiz list", () => {
    const page = readFileSync("src/app/admin/(protected)/quizzes/page.tsx", "utf8");
    const query = readFileSync("src/db/queries/quizzes.ts", "utf8");

    assert.match(page, /<QuizFilters/);
    const filters = readFileSync("src/app/admin/(protected)/quizzes/quiz-filters.tsx", "utf8");
    assert.match(filters, /name="q"[\s\S]*name="state"[\s\S]*name="type"[\s\S]*name="hasCorrect"/);
    assert.doesNotMatch(filters, /Применить/);
    assert.match(page, /<TH>Ответили правильно<\/TH>/);
    assert.match(page, /item.type === "guess-all" \? "Максимум очков"/);
    assert.match(page, /<PaginationNav[\s\S]*basePath="\/admin\/quizzes"/);
    assert.match(page, /className="grid gap-3 md:hidden"/);
    assert.match(page, /<TableWrap className="hidden md:block">/);
    assert.match(query, /containsNormalizedSearchSql\(quizzes\.question, searchQuery\)/);
    assert.match(query, /mediaItemSearchCondition\(searchQuery\)/);
    assert.match(query, /const condition = mediaItemSearchCondition\(query\)/);
    assert.match(query, /qp\.outcome = 'correct'/);
    assert.match(query, /earlier\.answer_media_item_id/);
    assert.match(query, /orderBy\(desc\(quizzes\.startsAt\), desc\(quizzes\.id\)\)/);
    assert.match(query, /limit\(ADMIN_QUIZZES_PAGE_SIZE\)[\s\S]*offset\(getOffset\(page, ADMIN_QUIZZES_PAGE_SIZE\)\)/);
  });
  it("searches quiz answers by selected media types and shows Russian type names", () => {
    const picker = readFileSync("src/components/quizzes/quiz-answer-picker.tsx", "utf8");
    const form = readFileSync("src/app/admin/(protected)/quizzes/quiz-form.tsx", "utf8");
    const route = readFileSync("src/app/api/admin/quizzes/title-search/route.ts", "utf8");
    const query = readFileSync("src/db/queries/quizzes.ts", "utf8");

    assert.match(picker, /mediaTypeName\(item\.mediaType\)/);
    assert.match(picker, /Ничего не найдено/);
    assert.match(picker, /params\.append\("mediaType", mediaType\)/);
    assert.match(picker, /isQuizMediaTypeAllowed\(allowedMediaTypes, selected\.mediaType\)/);
    assert.match(picker, /setQuery\(""\)/);
    assert.match(form, /allowedMediaTypes=\{selectedMediaTypes\}/);
    assert.match(route, /searchParams\.getAll\("mediaType"\)/);
    assert.match(query, /inArray\(mediaItems\.mediaType, \[\.\.\.mediaTypeFilter\]\)/);
  });
  it("keeps answer id out of public DTO", () => {
    const source = readFileSync("src/db/queries/quizzes.ts", "utf8");
    const section = source.slice(source.indexOf("export async function getActiveQuiz"), source.indexOf("export async function isQuizParticipant"));
    assert.doesNotMatch(section, /answerMediaItemId/);
  });
  it("has migration constraints and indexes", () => {
    const migration = readFileSync("drizzle-archive/pre-baseline/0063_quizzes.sql", "utf8");
    const participantsMigration = readFileSync("drizzle-archive/pre-baseline/0064_quiz_participants.sql", "utf8");
    assert.match(migration, /quizzes_period_check/); assert.match(migration, /quizzes_content_check/);
    assert.match(migration, /PRIMARY KEY\("quiz_id", "media_type"\)/); assert.match(migration, /quizzes_active_idx/);
    assert.match(migration, /quiz_media_types_media_type_idx/);
    assert.match(participantsMigration, /PRIMARY KEY\("quiz_id", "author_id"\)/);
    assert.match(participantsMigration, /quiz_participants_author_id_idx/);
    assert.match(participantsMigration, /ON DELETE cascade/);
    const attemptsMigration = readFileSync("drizzle-archive/pre-baseline/0074_quiz_attempts.sql", "utf8");
    assert.match(attemptsMigration, /"attempt_limit" integer DEFAULT 3 NOT NULL/);
    assert.match(attemptsMigration, /quizzes_attempt_limit_check/);
    assert.match(attemptsMigration, /"attempts_remaining" integer DEFAULT 3 NOT NULL/);
    assert.match(attemptsMigration, /ALTER COLUMN "attempts_remaining" DROP DEFAULT/);
    assert.match(attemptsMigration, /quiz_participants_outcome_check/);
    assert.match(attemptsMigration, /quiz_participants_completion_check/);
    assert.match(attemptsMigration, /quiz_participants_attempt_state_check/);
    const winnersMigration = readFileSync("drizzle-archive/pre-baseline/0075_quiz_winners.sql", "utf8");
    assert.match(winnersMigration, /SELECT DISTINCT ON \("quiz_id"\)/);
    assert.match(winnersMigration, /ORDER BY "quiz_id", "completed_at" ASC, "author_id" ASC/);
    assert.match(winnersMigration, /quiz_participants_winner_check/);
    assert.match(winnersMigration, /CREATE UNIQUE INDEX "quiz_participants_one_winner_idx"[\s\S]*WHERE "is_winner" = true/);
    const pointsMigration = readFileSync("drizzle-archive/pre-baseline/0105_quiz_points.sql", "utf8");
    assert.match(pointsMigration, /DROP INDEX "quiz_participants_one_winner_idx"/);
    assert.match(pointsMigration, /DROP CONSTRAINT "quiz_participants_winner_check"/);
    assert.match(pointsMigration, /DROP COLUMN "is_winner"/);
    assert.doesNotMatch(pointsMigration, /UPDATE|INSERT|DELETE FROM|CREATE INDEX/);

  });
  it("queues the historical achievement backfill during container migrations", () => {
    const migration = readFileSync("drizzle-archive/pre-baseline/0106_quiz_achievements_backfill.sql", "utf8");
    assert.match(migration, /INSERT INTO "job_runs"/);
    assert.match(migration, /'achievements.backfill'/);
    assert.match(migration, /jsonb_build_object\('achievementIds', jsonb_agg\("id" ORDER BY "id"\), 'batchSize', 100\)/);
    assert.match(migration, /WHERE "mechanic" = 'quiz.win.count' AND "enabled" = true/);
    assert.match(migration, /HAVING count\(\*\) > 0/);
    const journal = JSON.parse(readFileSync("drizzle-archive/pre-baseline/meta/_journal.json", "utf8"));
    assert.ok(journal.entries.some((entry: { tag: string }) => entry.tag === "0106_quiz_achievements_backfill"));
    assert.doesNotMatch(readFileSync("package.json", "utf8"), /quizzes:backfill-achievements/);
  });
  it("uses a shared archive context", () => {
    const page = readFileSync("src/app/archive/page.tsx", "utf8"); const catalog = readFileSync("src/app/media-items-catalog.tsx", "utf8");
    assert.match(page, /getActiveQuizParticipantState\(currentAuthor\.id\)/); assert.match(page, /activeQuiz=\{/); assert.doesNotMatch(catalog, /getActiveQuiz|db\./);
  });
  it("keeps participation independent from the quiz presentation route", () => {
    const query = readFileSync("src/db/queries/quizzes.ts", "utf8");
    const participationRoute = readFileSync("src/app/api/quizzes/active/participation/route.ts", "utf8");
    const guessRoute = readFileSync("src/app/quiz/guess/route.ts", "utf8");
    const modal = readFileSync("src/components/quizzes/quiz-modal.tsx", "utf8");
    const publicHeader = readFileSync("src/components/archive/public-site-header.tsx", "utf8");

    assert.match(query, /insert\(quizParticipants\)[\s\S]*onConflictDoNothing\(\)/);
    assert.match(participationRoute, /joinActiveQuiz\(author\.id\)/);
    assert.match(guessRoute, /checkQuizGuess\(Number\(titleId\), author\.id, undefined, quizId/);
    assert.match(guessRoute, /result\.kind === "not-participant"[\s\S]*status: 403/);
    assert.equal(existsSync("src/app/quiz/page.tsx"), false);
    const mainPage = readFileSync("src/app/page.tsx", "utf8");
    assert.match(mainPage, /quiz=\{activeQuiz/);
    assert.match(mainPage, /const \[activeQuiz[\s\S]*getActiveQuiz\(\)/);
    assert.doesNotMatch(mainPage, /author \? getActiveQuiz\(\) : Promise\.resolve\(null\)/);
    assert.match(mainPage, /authenticated=\{Boolean\(author\)\}/);
    assert.match(readFileSync("src/lib/archive/public-site-header.ts", "utf8"), /getActiveQuizParticipantState\(author\.id\)/);
    assert.match(guessRoute, /Некорректный квиз/);
    const inlineAnswer = readFileSync("src/components/quizzes/quiz-inline-answer.tsx", "utf8");
    const titleSearch = readFileSync("src/app/api/quizzes/[id]/title-search/route.ts", "utf8");
    assert.match(inlineAnswer, /selected \? <div className="flex justify-center"><QuizGuessButton/);
    assert.match(inlineAnswer, /participantState=\{participant\}/);
    assert.match(titleSearch, /!detail\.participant \|\| detail\.participant\.completed/);
    assert.match(titleSearch, /searchQuizAnswerTitles\(query, detail\.quiz\.mediaTypes, \{ showOtherMediaTypes: true \}\)/);
    assert.match(titleSearch, /private, no-store/);
    assert.match(modal, /<ActiveQuizPanel/);
    assert.match(modal, /quiz: ActiveQuiz \| null/);
    assert.match(modal, /onOpenArchive=\{openArchive\}/);
    assert.match(modal, /if \(pathname !== "\/archive"\) router\.push\("\/archive"\)/);
    assert.match(modal, /!quiz \? \([\s\S]*<QuizNoActiveState \/>/);
    const activeQuizPanel = readFileSync("src/components/quizzes/active-quiz-panel.tsx", "utf8");
    const archiveRiddle = readFileSync("src/app/main/archive-riddle.tsx", "utf8");
    const answerReveal = readFileSync("src/components/quizzes/quiz-answer-reveal.tsx", "utf8");
    const timer = readFileSync("src/components/quizzes/quiz-timer.tsx", "utf8");
    assert.match(answerReveal, /if \(!answer\) return null/);
    assert.match(timer, /useState<Date \| null>\(null\)/);
    assert.match(archiveRiddle, /useState<Date \| null>\(null\)/);
    assert.match(activeQuizPanel, /whitespace-pre-wrap text-lg/);
    assert.match(timer, /formatQuizTimeRemaining\(endsAt, now\)/);
    assert.doesNotMatch(activeQuizPanel, /formatQuizTimeRemaining/);
    assert.match(activeQuizPanel, /participant\?\.completed[\s\S]*<QuizResult participant=\{participant\}/);
    const result = readFileSync("src/components/quizzes/quiz-result.tsx", "utf8");
    assert.match(result, /Вы ответили правильно!/);
    assert.match(result, /participant\.awardedPoints \?\? participant\.points[\s\S]*participant\.bonusPoints/);
    assert.match(result, /Очков: \$\{score\}/);
    assert.match(result, /Вы исчерпали попытки/);
    assert.match(publicHeader, /participant=\{currentQuizParticipant\}/);
    assert.doesNotMatch(publicHeader, /visibleQuiz|isQuizCompleted/);
    assert.doesNotMatch(activeQuizPanel, /QuizWinner|quiz\.winner/);
    assert.doesNotMatch(query, /isWinner|existingWinner/);
    assert.match(modal, /view === "rules"[\s\S]*Как играть/);
    assert.match(modal, /mb-5 px-12 text-center sm:px-32[\s\S]*whitespace-nowrap media-carrier-font-pc-steam text-2xl sm:text-3xl/);
    assert.match(modal, /Открыть правила квиза/);
    assert.match(modal, /aria-label="Назад к квизу"[\s\S]*<ArrowLeft/);
    assert.match(modal, /left-2 top-2 z-20 flex items-center gap-1 sm:left-3 sm:top-3[\s\S]*style=\{\{ position: "absolute" \}\}/);
    assert.match(modal, /right-2 top-2 z-20[\s\S]*sm:right-3 sm:top-3[\s\S]*aria-label="Закрыть квиз"/);
    assert.match(modal, /getBoundingClientRect\(\)\.top/);
    assert.match(modal, /paddingTop: `\$\{dialogTop\}px`/);
    assert.match(modal, /dialogTop === null \? "items-center" : "items-start"/);
    assert.match(modal, /dialogTop === null \? "my-auto" : "my-0"/);
    const rules = readFileSync("src/components/quizzes/quiz-rules.tsx", "utf8");
    const detail = readFileSync("src/components/quizzes/quiz-detail-content.tsx", "utf8");
    assert.match(modal, /<QuizRules type=\{quiz\?\.type\} budget=\{quiz\?\.attemptLimit\} \/>/);
    assert.match(detail, /Открыть правила квиза/);
    assert.match(detail, /Назад к квизу/);
    assert.match(detail, /showRules[\s\S]*<QuizRules type=\{quiz\?\.type\} budget=\{quiz\?\.attemptLimit\} \/>/);
    assert.match(rules, /Чтобы принять участие, нужно нажать следующую кнопку/);
    assert.match(rules, /disabled[\s\S]*Искать ответ в архиве/);
    assert.match(rules, /disabled[\s\S]*Проверить догадку[\s\S]*<CircleHelp/);
    assert.match(rules, /<Heart aria-hidden="true"[\s\S]*<span aria-hidden="true"[^>]*>× 3<\/span>/);
    assert.doesNotMatch(modal, /Предыдущий вопрос|Открыть предыдущий вопрос/);
    assert.doesNotMatch(query, /getPreviousQuizHistory/);
  });
  it("persists and exposes atomic quiz attempt state", () => {
    const query = readFileSync("src/db/queries/quizzes.ts", "utf8");
    const actions = readFileSync("src/app/admin/(protected)/quizzes/actions.ts", "utf8");
    const participationRoute = readFileSync("src/app/api/quizzes/active/participation/route.ts", "utf8");
    const statusRoute = readFileSync("src/app/api/quizzes/active/status/route.ts", "utf8");
    const guessRoute = readFileSync("src/app/quiz/guess/route.ts", "utf8");
    const commentMigration = readFileSync("drizzle-archive/pre-baseline/0076_quiz_comment.sql", "utf8");
    const form = readFileSync("src/app/admin/(protected)/quizzes/quiz-form.tsx", "utf8");
    const newPage = readFileSync("src/app/admin/(protected)/quizzes/new/page.tsx", "utf8");
    const editPage = readFileSync("src/app/admin/(protected)/quizzes/[id]/edit/page.tsx", "utf8");

    assert.match(actions, /attemptLimit < 1 \|\| \(type !== "guess-all" && attemptLimit > 10/);
    assert.match(query, /attempt-limit-locked/);
    assert.match(query, /answer-configuration-locked/);
    assert.match(query, /isNotNull\(quizParticipants\.outcome\)[\s\S]*lt\(quizParticipants\.attemptsRemaining, sql`\$\{current\.attemptLimit\} \+ \$\{quizParticipants\.bonusPoints\}`\)/);
    assert.match(form, /item\?\.hasAnswers[\s\S]*name="answerMediaItemId"/);
    assert.match(form, /Правильная запись и допустимые типы заблокированы после первого ответа участника/);
    assert.match(actions, /answer-configuration-locked/);
    assert.match(query, /attemptsRemaining: active\.type === "guess-all" \? 0 : active\.attemptLimit/);
    assert.match(query, /\.for\("update"\)/);
    assert.match(query, /participant\.attemptsRemaining - 1/);
    assert.match(query, /attemptsRemaining === 0 \? "exhausted"/);
    assert.match(query, /correct \? "correct"/);
    assert.match(participationRoute, /Response\.json\(\{ participant: result\.participant \}\)/);
    assert.match(participationRoute, /result\.kind === "ineligible"[\s\S]*status: 409/);
    assert.match(query, /allowedTypes\.some\(\(\{ mediaType \}\) => !enabledMediaTypeCodes\.has\(mediaType\)\)/);
    assert.match(actions, /mediaTypes\.length === 0[\s\S]*media-types/);
    assert.match(query, /input\.mediaTypes\.length === 0/);
    assert.match(form, />\s*Все\s*</);
    assert.match(form, /disabled=\{isPending \|\| selectedMediaTypes\.length === 0\}/);
    assert.match(statusRoute, /getActiveQuizParticipantState\(author\.id\)/);
    assert.match(guessRoute, /correct: result\.correct[\s\S]*participant: result\.participant/);
    assert.match(guessRoute, /result\.kind === "completed"[\s\S]*status: 409/);
    assert.match(commentMigration, /ADD COLUMN "comment" text/);
    assert.match(commentMigration, /char_length\("comment"\) <= 2000/);
    assert.match(form, /name="comment"[\s\S]*maxLength=\{2000\}/);
    assert.match(newPage, /href="\/admin\/quizzes"[\s\S]*<ArrowLeft \/>[\s\S]*Назад/);
    assert.match(editPage, /href="\/admin\/quizzes"[\s\S]*<ArrowLeft \/>[\s\S]*Назад/);
    assert.match(query, /comment: correct \? quiz\.comment : null/);
    assert.match(guessRoute, /comment: result\.correct \? result\.comment : null/);
  });
  it("keeps completion atomic under the quiz lock and loads historical author statistics", () => {
    const query = readFileSync("src/db/queries/quizzes.ts", "utf8");
    const guess = query.slice(query.indexOf("export async function checkQuizGuess"), query.indexOf("export async function searchQuizAnswerTitles"));
    const quizLock = guess.indexOf("from(quizzes)");
    const participantLock = guess.indexOf("from(quizParticipants)");
    assert.ok(quizLock >= 0 && participantLock > quizLock);
    assert.match(guess, /from\(quizzes\)[\s\S]*\.for\("update"\)[\s\S]*from\(quizParticipants\)[\s\S]*\.for\("update"\)/);
    assert.doesNotMatch(guess, /isWinner|existingWinner/);
    assert.match(guess, /if \(participant\.outcome\)[\s\S]*kind: "completed"/);
    assert.match(guess, /runInDomainEventTransaction[\s\S]*if \(outcome\) \{[\s\S]*type: "quiz\.completed"/);
    assert.match(guess, /aggregateId: `\$\{quiz\.id\}:\$\{authorId\}`/);
    assert.match(guess, /payload: \{ authorId, outcome, quizId: quiz\.id \}/);
    assert.match(query, /getAuthorQuizStatistics[\s\S]*isNotNull\(quizParticipants\.completedAt\)[\s\S]*orderBy\(asc\(quizParticipants\.completedAt\), asc\(quizParticipants\.quizId\)\)/);
    assert.match(query, /durationSeconds: sql<number>`extract\(epoch from \(\$\{quizParticipants\.completedAt\} - \$\{quizzes\.startsAt\}\)\)::float`/);
  });
  it("renders quiz lives in the shared public external-interface layer", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    const layer = readFileSync("src/components/external-interface/external-interface-layer.tsx", "utf8");
    const participationButton = readFileSync("src/components/quizzes/quiz-participation-button.tsx", "utf8");
    const guessButton = readFileSync("src/components/quizzes/quiz-guess-button.tsx", "utf8");
    const preview = readFileSync("src/app/media-catalog-preview.tsx", "utf8");
    const archiveRiddle = readFileSync("src/app/main/archive-riddle.tsx", "utf8");
    const publicHeader = readFileSync("src/components/archive/public-site-header.tsx", "utf8");
    const globals = readFileSync("src/app/globals.css", "utf8");

    assert.match(layout, /<ExternalInterfaceLayer>/);
    assert.match(layer, /\/api\/user-hud/);
    assert.match(layer, /isAdminRoute/);
    assert.match(layer, /quizParticipant && !quizParticipant\.completed/);
    assert.match(layer, /showRatingCoachMark: !consentRequired && !pageUnavailable && onboarding\.showRatingCoachMark/);
    assert.match(layer, /setQuizParticipant,/);
    assert.match(layer, /requestGenerationRef\.current === requestGeneration/);
    const livesCounter = readFileSync("src/components/quizzes/quiz-lives-counter.tsx", "utf8");
    assert.match(livesCounter, /participant\.type === "mosaic" \? "очков" : "попыток"/);
    assert.match(layer, /visibleParticipant && !inlineQuizCounters\[visibleParticipant\.quizId\]/);
    assert.match(layer, /<QuizLivesCounter participant=\{visibleParticipant\}/);
    assert.match(livesCounter, /aria-label=\{`Осталось [\s\S]*participant\.attemptsRemaining[\s\S]*participant\.attemptLimit/);
    assert.match(layer, /bottom-\[max\(1rem,env\(safe-area-inset-bottom\)\)\]/);
    assert.match(layer, /sm:bottom-\[max\(1\.75rem,env\(safe-area-inset-bottom\)\)\]/);
    assert.match(layer, /min-\[1800px\]:contents[\s\S]*min-\[1800px\]:fixed[\s\S]*min-\[1800px\]:top-\[calc\(env\(safe-area-inset-top\)\+1\.25rem\)\]/);
    assert.match(livesCounter, /<Heart aria-hidden="true"[\s\S]*<span aria-hidden="true"[^>]*>× \{participant\.attemptsRemaining\}<\/span>/);
    assert.match(participationButton, /setQuizParticipant/);
    assert.match(participationButton, /export function useQuizParticipation/);
    assert.ok(archiveRiddle.includes('router.push(`/quizzes/${quiz.id}`)'));
    assert.doesNotMatch(archiveRiddle, /OPEN_QUIZ_MODAL_EVENT|dispatchEvent/);
    assert.match(publicHeader, /window\.addEventListener\(OPEN_QUIZ_MODAL_EVENT, openQuizModal\)/);
    assert.match(archiveRiddle, /if \(!authenticated\)[\s\S]*setLoginOpen\(true\)/);
    assert.match(archiveRiddle, /onClick=\{openQuiz\}/);
    assert.match(archiveRiddle, /<AuthorLoginModal[\s\S]*router\.refresh\(\)/);
    assert.match(archiveRiddle, /onKeyDown=\{quiz\?\.audioUrl \? undefined : handleCardKeyDown\}/);
    assert.doesNotMatch(archiveRiddle, /ImageViewer|stopPropagation|cursor-zoom-in/);
    assert.match(
      archiveRiddle,
      /archive-riddle-timer ml-auto shrink-0 whitespace-nowrap text-right text-xs/,
    );
    assert.doesNotMatch(globals, /archive-riddle-timer-(?:desktop|mobile)/);
    assert.doesNotMatch(archiveRiddle, /<QuizParticipationButton/);
    assert.match(guessButton, /setQuizParticipant/);
    assert.match(guessButton, /data\.correct \|\| data\.participant\?\.outcome === "exhausted"/);
    assert.match(guessButton, /<QuizGuessResultModal[\s\S]*result=\{result\}/);
    assert.match(guessButton, /quizParticipant\?\.completed === true/);
    assert.match(guessButton, /isQuizCompleted \? null/);
    assert.match(guessButton, /role="dialog"/);
    assert.match(guessButton, /Верно!/);
    assert.match(guessButton, /Попытки закончились/);
    assert.match(guessButton, /src="\/mascot\/deadz_quiz_fail\.webp"/);
    assert.doesNotMatch(guessButton, /isWinner|"winner"|deadz_quiz_win/);
    assert.match(guessButton, /participant\?\.points/);
    assert.match(guessButton, /<X className="size-4"/);
    assert.match(guessButton, /src="\/mascot\/deadz_quiz_correct\.webp"/);
    assert.match(guessButton, /AUTHOR_RATING_TONE_CLASS_NAMES\.good/);
    assert.doesNotMatch(guessButton, /ArchiveTooltip/);
    assert.match(guessButton, /variant === "preview" \? "w-full"/);
    assert.match(preview, /<AuthorMediaStatusControls[\s\S]*<QuizGuessButton titleId=\{item\.id\} variant="preview"/);
    assert.match(guessButton, /setTimeout\([\s\S]*3_000/);
    assert.match(guessButton, /disabled=\{disabled \|\| pending \|\| cooldown\}/);
    assert.match(guessButton, /isCorrect && comment/);
    assert.match(guessButton, /whitespace-pre-wrap/);
    assert.match(guessButton, /text: response\.ok \? "Неверно"/);
  });
  it("proxies production quiz images through the protected nginx location", () => {
    const route = readFileSync("src/app/quiz-images/[...objectKey]/route.ts", "utf8");
    const nginx = readFileSync("deploy/nginx/zadrotto.conf", "utf8");

    assert.match(route, /"X-Accel-Redirect": `\/_quiz-images\//);
    assert.match(route, /authorized[\s\S]*isAssignedQuizImageObjectKey[\s\S]*isActiveQuizImageObjectKey/);
    assert.match(nginx, /location \^~ \/_quiz-images\/ \{[\s\S]*?internal;[\s\S]*?proxy_pass/);
  });
  it("loads protected quiz previews in the browser instead of the cookie-less image optimizer", () => {
    const picker = readFileSync("src/components/achievements/achievement-image-picker.tsx", "utf8");

    assert.match(picker, /src=\{previewUrl\} unoptimized/);
  });
});
