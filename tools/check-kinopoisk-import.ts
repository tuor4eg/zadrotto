import { createKinopoiskImportProvider } from "../src/lib/collection-import/kinopoisk";
import { createVotesPageLoader } from "../src/lib/collection-import/kinopoisk/http";

async function main() {
  const [input, flag, ...extra] = process.argv.slice(2);
  if (!input || (flag && flag !== "--match") || extra.length) {
    console.error("Использование: node --import tsx tools/check-kinopoisk-import.ts <ID или URL профиля> [--match]");
    process.exitCode = 2;
    return;
  }
  const startedAt = performance.now();
  let kinopoisk = 0;
  const provider = createKinopoiskImportProvider(() => createVotesPageLoader(() => { kinopoisk++; }));
  const result = await provider.fetchCollection(input);

  let matching;
  if (result.ok && flag === "--match") {
    const [{ matchKinopoiskCollection }, { getDbClient }, { closeRedisClient }] = await Promise.all([
      import("../src/lib/collection-import/kinopoisk/matching"), import("../src/db"), import("../src/lib/services/redis"),
    ]);
    try {
      matching = await matchKinopoiskCollection(result.entries);
    } finally {
      await Promise.all([getDbClient().end({ timeout: 1 }), closeRedisClient()]);
    }
  }

  const entries = result.ok && matching
    ? result.entries.map((entry, index) => ({ ...entry, match: matching.results[index] }))
    : undefined;
  const tmdb = matching?.requests ?? 0;
  console.log(JSON.stringify({
    ...result,
    ...(entries && { entries, matchingDurationMs: matching?.durationMs }),
    externalRequests: { kinopoisk, tmdb, total: kinopoisk + tmdb },
    durationMs: Math.round(performance.now() - startedAt),
  }, null, 2));
  if (!result.ok || matching?.results.some(({ status }) => status === "error")) process.exitCode = 1;
}

void main().catch(() => {
  console.error("Не удалось выполнить диагностику сопоставления. Проверьте конфигурацию PostgreSQL и провайдеров.");
  process.exitCode = 1;
});
