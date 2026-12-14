import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("public quizzes section is restricted to registered authors", () => {
  const page = read("src/app/quizzes/page.tsx");
  const header = read("src/components/archive/public-site-header.tsx");

  assert.match(page, /const author = await requireAuthor\(\)/);
  assert.match(page, /<PublicSiteHeader \{\.\.\.headerState\.headerProps\} \/>/);
  assert.match(header, /\.\.\.\(author \? \[QUIZZES_MENU_ITEM\] : \[\]\)/);
  assert.match(header, /href: "\/quizzes", label: "Квизы"/);
});

test("public quizzes section separates the intro and current quiz widgets", () => {
  const page = read("src/app/quizzes/page.tsx");
  const widget = read("src/components/quizzes/quizzes-hero.tsx");
  const currentQuiz = read("src/app/main/archive-riddle.tsx");
  const noActiveState = read("src/components/quizzes/quiz-no-active-state.tsx");

  assert.match(page, /grid shrink-0 gap-3 lg:grid-cols-3[\s\S]*lg:col-span-2[\s\S]*<QuizzesHero statistics=\{statistics\} \/>[\s\S]*<ArchiveRiddle/);
  assert.match(page, /<ArchiveRiddle[\s\S]*quiz=\{activeQuiz\}/);
  assert.match(page, /<ArchiveRiddle[\s\S]*size="large"/);
  assert.match(widget, /sm:min-h-\[320px\][^"\n]*lg:h-\[360px\]/);
  assert.match(currentQuiz, /className=\{`max-w-full rounded-md object-contain \$\{imageMaxHeightClassName\}`\}/);
  assert.match(currentQuiz, /setInterval\(\(\) => setNow\(new Date\(\)\), 1_000\)/);
  assert.match(currentQuiz, /<QuizNoActiveState compact=\{size === "default"\} \/>/);
  assert.doesNotMatch(currentQuiz, /QuizWinner|quiz\.winner/);
  assert.match(currentQuiz, /max-h-\[250px\]/);
  assert.match(currentQuiz, /max-h-\[170px\]/);
  assert.match(noActiveState, /src="\/quiz_no_active_placeholder\.webp"/);
  assert.match(noActiveState, /Новый квиз уже готовится/);
  assert.match(noActiveState, /Загляни чуть позже — хорошие вопросы всегда возвращаются/);
  assert.equal(existsSync("public/quiz_no_active_placeholder.webp"), true);
  assert.ok(statSync("public/quiz_no_active_placeholder.webp").size < 100_000);
  assert.match(widget, /src="\/back_quizzes\.webp"[\s\S]*style=\{\{ opacity: 0\.25 \}\}/);
  assert.match(widget, /backgroundSize: "auto 100%"/);
  assert.match(widget, /<ArchivePageHeading[^>]*title="Квизы"/);
  assert.match(widget, /Проверь свои знания или узнай что-то новое\. Здесь тебя ждут интересные вопросы и хорошая компания/);
  assert.doesNotMatch(widget, /CircleHelp/);
  assert.match(widget, /maskImage: "linear-gradient\(to right, transparent/);
  assert.equal(existsSync("public/back_quizzes.webp"), true);
  assert.ok(statSync("public/back_quizzes.webp").size < 300_000);
});

test("quiz hero promotes key statistics and keeps point totals available in the profile widget", () => {
  const hero = read("src/components/quizzes/quizzes-hero.tsx");
  const heroStatistics = read("src/components/quizzes/quiz-hero-statistics.tsx");
  const lowerStatistics = read("src/components/author/author-quiz-statistics.tsx");

  assert.match(hero, /<QuizHeroStatistics[\s\S]*playedCount=\{statistics\.playedCount\}[\s\S]*totalPoints=\{statistics\.totalPoints\}/);
  assert.match(heroStatistics, /icon: Gamepad2[\s\S]*label: "Сыграно"/);
  assert.match(heroStatistics, /icon: Trophy[\s\S]*label: "Очков"/);
  assert.match(heroStatistics, /icon: Flame[\s\S]*label: "Текущая серия"/);
  assert.match(heroStatistics, /size-5 text-stone-900 sm:size-6/);
  assert.match(heroStatistics, /media-carrier-font-pc-steam text-2xl font-semibold[^"\n]*sm:text-3xl/);
  assert.match(heroStatistics, /mt-auto grid w-full grid-cols-3 pt-6/);
  assert.match(heroStatistics, /border-l border-stone-400\/30/);
  assert.match(heroStatistics, /\.filter\(\(item\) => item\.value > 0\)/);
  assert.match(heroStatistics, /if \(items\.length === 0\) return null/);
  assert.match(hero, /relative z-20 flex h-full w-full flex-col/);
  assert.match(lowerStatistics, /label: "Очков"[\s\S]*statistics\.totalPoints/);
  assert.doesNotMatch(lowerStatistics, /label: "(?:Сыграно|Текущая серия)"/);
});

test("public quizzes section contains three equal lower widgets and owns quiz statistics", () => {
  const page = read("src/app/quizzes/page.tsx");
  const statistics = read("src/components/author/author-quiz-statistics.tsx");
  const emptyState = read("src/components/quizzes/quiz-empty-state.tsx");

  assert.match(page, /getAuthorQuizStatistics\(author\.id\)/);
  assert.match(page, /getQuizLeaderboard\(100\)/);
  assert.match(page, /grid flex-1 items-stretch gap-3 lg:min-h-0 lg:grid-cols-3/);
  assert.match(page, /<AuthorQuizStatistics statistics=\{statistics\} \/>/);
  assert.match(page, /<QuizLeaderboard items=\{leaderboard\} fitRows \/>/);
  assert.match(page, /getQuizArchive\(100\)/);
  assert.match(page, /<QuizArchiveList items=\{archiveItems\} fitRows \/>/);
  assert.match(statistics, /Твоя статистика/);
  assert.match(statistics, /label: "Общее время"[\s\S]*formatQuizDuration\(statistics\.totalTimeSeconds\)/);
  assert.match(statistics, /statistics\.playedCount === 0/);
  assert.match(statistics, /imageSrc="\/quiz_stat_placeholder\.webp"/);
  assert.match(statistics, /Пройди первый квиз —[\s\S]*здесь появится твоя статистика/);
  assert.match(statistics, /Сколько знаний в твоём инвентаре\?[\s\S]*Скоро узнаем!/);
  assert.equal(existsSync("public/quiz_stat_placeholder.webp"), true);
  assert.ok(statSync("public/quiz_stat_placeholder.webp").size < 100_000);
  assert.match(emptyState, /grid-rows-\[8\.5rem_3\.5rem_minmax\(4rem,auto\)\]/);
  assert.match(emptyState, /relative h-32 w-56/);
});

test("current quiz and archive widgets use the same column width", () => {
  const page = read("src/app/quizzes/page.tsx");

  assert.match(page, /grid shrink-0 gap-3 lg:grid-cols-3/);
  assert.match(page, /lg:col-span-2[\s\S]*<QuizzesHero/);
});

test("quiz archive links each row to its quiz page", () => {
  const archive = read("src/components/quizzes/quiz-archive-list.tsx");
  const query = read("src/db/queries/quizzes.ts");

  assert.match(query, /getQuizArchive[\s\S]*lte\(quizzes\.endsAt, currentTime\)/);
  assert.match(query, /participantCount: sql<number>`count\(\*\)::int`/);
  assert.match(query, /correctCount: sql<number>`count\(\*\) filter \(where \$\{quizParticipants\.outcome\} = 'correct'\)::int`/);
  assert.match(query, /mediaTypesByQuizId/);
  assert.match(archive, /Архив квизов/);
  assert.match(archive, /<dt className="sr-only">Участников<\/dt>/);
  assert.match(archive, /<dd>\{item\.participantCount\.toLocaleString\("ru-RU"\)\}<\/dd>/);
  assert.doesNotMatch(archive, /Участников:/);
  assert.doesNotMatch(archive, /w-28/);
  assert.match(archive, /item\.correctCount/);
  assert.doesNotMatch(archive, /winnerName|Победитель|Нет победителя/);
  assert.match(archive, /href="\/quizzes\/archive"/);
  assert.match(archive, /Смотреть всё →/);
  assert.ok(archive.includes('href={`/quizzes/${item.id}`}'));
  assert.match(archive, /imageSrc="\/quiz_archieve_placeholder\.webp"/);
  assert.match(archive, /Здесь пока нет завершенных квизов/);
  assert.match(archive, /Самое время стать частью истории/);
  assert.equal(existsSync("public/quiz_archieve_placeholder.webp"), true);
  assert.ok(statSync("public/quiz_archieve_placeholder.webp").size < 100_000);
});

test("archived quiz page reuses the modal panel without offering active quiz participation", () => {
  const page = read("src/app/quizzes/[id]/page.tsx");
  const panel = read("src/components/quizzes/active-quiz-panel.tsx");
  const mosaic = read("src/components/quizzes/mosaic-game.tsx");
  const query = read("src/db/queries/quizzes.ts");
  const detailQuery = query.slice(query.indexOf("export async function getQuizById"), query.indexOf("export async function getQuizArchivePage"));

  assert.match(page, /await requireAuthor\(\)/);
  assert.match(page, /if \(!detail\) notFound\(\)/);
  assert.match(page, /<QuizDetailContent\s+finished=\{detail.finished\}/);
  assert.match(page, /participant=\{detail.participant\}/);
  assert.match(detailQuery, /eq\(quizzes.id, id\), eq\(quizzes.enabled, true\), lte\(quizzes.startsAt/);
  assert.match(detailQuery, /eq\(quizParticipants.quizId, id\), eq\(quizParticipants.authorId, authorId\)/);
  assert.doesNotMatch(detailQuery, /answerMediaItemId/);
  assert.doesNotMatch(panel, /formatQuizTimeRemaining/);
  assert.match(panel, /finished \? null :[\s\S]*<QuizParticipationButton/);
  assert.doesNotMatch(panel, /Квиз завершён/);
  assert.match(mosaic, /expired \? null : <QuizParticipationButton/);
  assert.doesNotMatch(mosaic, /Квиз завершён/);
});

test("quiz answer is revealed only after victory or the deadline for both quiz types", () => {
  const query = read("src/db/queries/quizzes.ts");
  const reveal = query.slice(query.indexOf("export async function getRevealedQuizAnswer"), query.indexOf("export async function getQuizById"));
  const route = read("src/app/api/quizzes/[id]/answer/route.ts");
  assert.match(reveal, /eq\(quizParticipants.authorId, authorId\)/);
  assert.match(reveal, /or\(lte\(quizzes.endsAt, sql`now\(\)`\), eq\(quizParticipants.outcome, "correct"\)\)/);
  assert.doesNotMatch(reveal, /exhausted/);
  const game = read("src/components/quizzes/mosaic-game.tsx");
  assert.match(game, /const solved = participant.outcome === "correct"/);
  assert.match(game, /if \(finished \|\| solved\) return/);
  assert.match(game, /solved \|\| finished \|\| expired \? <MosaicPoster/);
  assert.match(game, /solved=\{solved\}/);
  const dialog = read("src/components/quizzes/quiz-guess-button.tsx");
  assert.match(dialog, /isCorrect && mosaicQuizId \? \([\s\S]*?<img/);
  assert.match(dialog, /isCorrect && mosaicQuizId \? <div[^>]*><QuizAnswerReveal/);
  assert.match(reveal, /eq\(quizzes.enabled, true\), lte\(quizzes.startsAt/);
  assert.match(reveal, /eq\(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS\)/);
  assert.match(route, /if \(!author\).*status: 401/);
  assert.match(route, /private, no-store/);
});

test("quiz leaderboard ranks authors by all correct answer points and elapsed time", () => {
  const leaderboard = read("src/components/quizzes/quiz-leaderboard.tsx");
  const query = read("src/db/queries/quizzes.ts");

  assert.match(query, /getQuizLeaderboard[\s\S]*isNotNull\(quizParticipants\.completedAt\)/);
  assert.match(query, /totalPoints: sql<number>`[\s\S]*sum\([\s\S]*quizParticipants\.awardedPoints/);
  assert.match(query, /totalTimeSeconds: sql<number>`sum\(extract\(epoch from \(\$\{quizParticipants\.completedAt\} - \$\{quizParticipants\.joinedAt\}\)\)\) filter \(where \$\{quizParticipants\.outcome\} = 'correct'\)::float`/);
  assert.match(query, /groupBy\(authors\.id, authors\.name, authors\.avatarObjectKey\)/);
  assert.match(query, /having\(sql`[\s\S]*quizParticipants\.awardedPoints[\s\S]*> 0`\)/);
  assert.match(query, /orderBy\([\s\S]*desc\(sql`[\s\S]*quizParticipants\.awardedPoints[\s\S]*asc\(sql`sum\(extract\(epoch from \(\$\{quizParticipants\.completedAt\} - \$\{quizParticipants\.joinedAt\}\)\)\) filter \(where \$\{quizParticipants\.outcome\} = 'correct'\)`\),[\s\S]*asc\(authors\.name\),[\s\S]*asc\(authors\.id\)/);
  assert.doesNotMatch(query, /isWinner|winnerCount|winnerName/);
  assert.match(query, /limit\(limit\)/);
  assert.match(leaderboard, /Таблица лидеров/);
  assert.match(leaderboard, /href="\/quizzes\/leaderboard"/);
  assert.match(leaderboard, /Смотреть всё →/);
  assert.match(leaderboard, /rankOffset \+ index \+ 1/);
  assert.match(query, /export async function getQuizLeaderboardPage/);
  assert.match(query, /\.offset\(offset\)/);
  const leaderboardPage = read("src/app/quizzes/leaderboard/page.tsx");
  assert.match(leaderboardPage, /getQuizLeaderboardPage/);
  assert.match(leaderboardPage, /<PaginationNav[\s\S]*basePath="\/quizzes\/leaderboard"[\s\S]*itemLabel="пользователей"/);
  assert.match(leaderboardPage, /showAllLink=\{false\}/);
  assert.match(leaderboardPage, /rankOffset=\{\(leaderboard\.page - 1\) \* leaderboard\.pageSize\}/);
  assert.match(leaderboard, />\s*#\s*<[\s\S]*Пользователь[\s\S]*Очк[\s\S]*Время/);
  assert.match(leaderboard, /href=\{`\/users\/\$\{item\.authorId\}`\}/);
  assert.match(leaderboard, /\{item\.totalPoints\}/);
  assert.match(leaderboard, /formatQuizDuration\(item\.totalTimeSeconds\)/);
  assert.match(leaderboard, /table-auto/);
  assert.match(leaderboard, /w-full pb-2 font-normal">Пользователь/);
  assert.match(leaderboard, /w-px whitespace-nowrap pb-2 pl-3 text-right font-normal/);
  assert.match(leaderboard, /whitespace-nowrap py-2 pl-3 text-right/);
  assert.match(leaderboard, /imageSrc="\/quiz_win_placeholder\.webp"/);
  assert.match(leaderboard, /Пьедестал пока пустует/);
  assert.match(leaderboard, /Стань одним из первых, кто пройдёт квиз,[\s\S]*и попади в таблицу лучших![\s\S]*Всё только начинается/);
  assert.equal(existsSync("public/quiz_win_placeholder.webp"), true);
  assert.ok(statSync("public/quiz_win_placeholder.webp").size < 100_000);
});
