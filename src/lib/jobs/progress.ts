export type JobProgress = { done: number | null; total: number | null; percent: number | null; stage: string | null; stats: { label: string; value: number }[] };
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
const STAGES: Record<string, string> = { identity: "Сопоставление", catalogue: "Каталог", profiles: "Профили", images: "Изображения", request: "Заявки", complete: "Завершение" };
const STATS = [
  ["matched", "Совпадений Shikimori"], ["unmatched", "Совпадений не найдено"],
  ["russianTitles", "Русских названий"], ["russianDescriptions", "Русских описаний"], ["requestErrors", "Ошибок запросов"],
  ["noRussian", "Совпадений без русской локализации"],
  ["processed", "Обработано"], ["failed", "Ошибок"], ["skipped", "Пропущено"], ["created", "Создано"],
  ["updated", "Обновлено"], ["approved", "Одобрено"], ["storedImages", "Изображений сохранено"], ["missingImages", "Без портрета у источника"],
  ["processedPlatforms", "Платформ обработано"], ["remainingPlatforms", "Платформ осталось"], ["errors", "Ошибок"],
  ["newRequests", "Новых заявок"], ["createdRequests", "Новых заявок"], ["applied", "Применено"],
] as const;
/** Only known counters are exposed. Cursors/IDs are never a denominator for percentages. */
export function getJobProgress(type: string, payloadValue: unknown): JobProgress {
  const payload = record(payloadValue);
  const checkpoint = record(payload.profileCheckpoint ?? payload.checkpoint);
  const counters = record(checkpoint.counters);
  if (type === "media.creator-images-reconcile") {
    const labels = [["checked", "Проверено"], ["healthy", "Исправных"], ["missing", "Нет изображения"], ["restored", "Восстановлено"], ["skipped", "Пропущено"], ["failed", "Ошибок"]] as const;
    return {
      done: count(counters.checked), total: null, percent: null, stage: checkpoint.phase === "platforms" ? "Логотипы платформ" : "Фотографии и логотипы создателей",
      stats: labels.flatMap(([key, label]) => {
        const value = count(counters[key]);
        return value === null ? [] : [{ label, value }];
      }),
    };
  }
  if (type === "media.covers-reconcile") {
    const labels = [
      ["checked", "Проверено"], ["healthy", "Исправных"], ["missingOriginal", "Нет оригинала"],
      ["missingThumbnail", "Нет миниатюры"], ["empty", "Без обложки"], ["restored", "Восстановлено"],
      ["replaced", "Заменено"], ["skipped", "Пропущено"], ["failed", "Ошибок"], ["external", "Внешние ссылки"],
    ] as const;
    const stats = labels.flatMap(([key, label]) => {
      const value = count(counters[key]);
      return value === null ? [] : [{ label, value }];
    });
    return {
      done: count(counters.checked), total: null, percent: null,
      stage: checkpoint.phase === "media-items" ? "Обложки записей" : checkpoint.phase === "title-parts" ? "Обложки частей" : null,
      stats,
    };
  }
  if (type === "media.musicbrainz-discography-cleanup") {
    return { done: count(checkpoint.processed), total: null, percent: null, stage: "Очистка дискографий",
      stats: [["processed", "Проверено частей"], ["removed", "Удалено"], ["skippedUnknown", "Недостаточно данных"], ["skippedProtected", "Есть оценки или рецензии"]].flatMap(([key, label]) => {
        const value = count(checkpoint[key]); return value === null ? [] : [{ label, value }];
      }) };
  }
  if (type === "media.musicbrainz-discography" || type === "media.musicbrainz-discography-backfill") {
    return { done: count(checkpoint.processed), total: null, percent: null,
      stage: type === "media.musicbrainz-discography" ? "Импорт дискографии" : "Постановка исполнителей в очередь",
      stats: [["processed", "Обработано"], ["editionWarnings", "Неполных данных издания"], ["enqueued", "Поставлено задач"]].flatMap(([key, label]) => {
        const value = count(checkpoint[key]); return value === null ? [] : [{ label, value }];
      }) };
  }
  if (type === "media.tmdb-season-episodes") {
    const stages: Record<string, string> = { "provider-disabled": "TMDB выключен", "credentials-missing": "Не настроен доступ к TMDB", episodes: "Серии сезонов", complete: "Обработка завершена", "budget-exhausted": "Лимит HTTP-попыток исчерпан", "season-budget-exhausted": "Лимит сезонов исчерпан", "time-budget-exhausted": "Время запуска исчерпано" };
    return { done: count(checkpoint.seasonsProcessed), total: null, percent: null,
      stage: typeof checkpoint.stage === "string" ? stages[checkpoint.stage] ?? null : null,
      stats: [["attempts", "HTTP-попыток"], ["seasonsProcessed", "Сезонов обработано"], ["cached", "Из кеша"], ["failed", "Ошибок"]].flatMap(([key, label]) => {
        const value = count(checkpoint[key]); return value === null ? [] : [{ label, value }];
      }) };
  }
  if (type === "media.musicbrainz-tracklists") {
    const stages: Record<string, string> = { "provider-disabled": "MusicBrainz выключен", tracklists: "Треклисты", complete: "Обработка завершена", "budget-exhausted": "Лимит HTTP-попыток исчерпан", "album-budget-exhausted": "Лимит альбомов исчерпан", "time-budget-exhausted": "Время запуска исчерпано" };
    return { done: (count(checkpoint.processed) ?? 0) + (count(checkpoint.failed) ?? 0), total: null, percent: null,
      stage: typeof checkpoint.stage === "string" ? stages[checkpoint.stage] ?? null : null,
      stats: [["attempts", "HTTP-попыток"], ["albumsProcessed", "Альбомов обработано"], ["processed", "Релизов обработано"], ["cached", "Из кеша"], ["failed", "Ошибок"]].flatMap(([key, label]) => {
        const value = count(checkpoint[key]); return value === null ? [] : [{ label, value }];
      }) };
  }
  if (type === "media.metadata-backfill" && !payload.creatorsOnly) {
    const progress = record(payload.backfillCheckpoint);
    if (Array.isArray(progress.itemIds) && Array.isArray(progress.completedIds)) {
      const result = record(progress.result);
      return { done: progress.completedIds.length, total: progress.itemIds.length,
        percent: progress.itemIds.length ? Math.floor(progress.completedIds.length / progress.itemIds.length * 100) : 100,
        stage: "Заполнение метаданных",
        stats: [{ label: "Обновлено", value: count(result.updated) ?? 0 }, { label: "Пропущено", value: count(result.skipped) ?? 0 }] };
    }
  }
  const values = { ...payload, ...checkpoint, ...counters };
  const stats: JobProgress["stats"] = [];
  for (const [key, label] of STATS) {
    const value = count(values[key]);
    if (value !== null && !stats.some(stat => stat.label === label)) stats.push({ label: key === "missingImages" && type === "media.creator-images-backfill" ? "Без изображения у источника" : label, value });
  }
  let done: number | null = count(values.processed);
  const failed = count(values.failed) ?? 0;
  if (done !== null) done += failed;
  let total = count(values.total);
  if (type === "provider.snapshots") {
    const targets = Array.isArray(payload.profileTargets) ? payload.profileTargets : Array.isArray(payload.creatorIds) ? payload.creatorIds : Array.isArray(payload.mediaItemIds) ? payload.mediaItemIds : null;
    if (targets) {
      const from = count(payload.afterId) ?? 0;
      const through = count(payload.throughId);
      total = targets.filter(id => typeof id !== "number" || (id > from && (through === null || id <= through))).length;
    }
    if (payload.onlyMissingSnapshots || payload.profileCheckpoint) total = null;
    if (Array.isArray(payload.profileTargets)) { total = payload.profileTargets.length; done = count(checkpoint.nextTargetIndex) ?? done; }
  }
  if (type === "media.platform-logos-sync") {
    // Stage positions are local to each pass, not progress for the whole job.
    done = null; total = null;
  }
  if (Array.isArray(payload.reports) && stats.length === 0) stats.push({ label: "Проверено", value: payload.reports.length });
  const percent = done !== null && total !== null && total > 0 ? Math.min(100, Math.floor(done / total * 100)) : null;
  return { done, total, percent, stage: typeof checkpoint.stage === "string" ? STAGES[checkpoint.stage] ?? null : null, stats };
}
