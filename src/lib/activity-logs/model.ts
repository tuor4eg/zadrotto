export const ACTIVITY_ACTOR_TYPES = ["admin", "author", "system"] as const;
export const ACTIVITY_STATUSES = ["success", "failure"] as const;
export const ACTIVITY_SEVERITIES = ["info", "warning", "critical"] as const;

export const ACTIVITY_ENTITY_TYPES = [
  "access-profile",
  "author",
  "author-token",
  "author-account",
  "author-registration-settings",
  "email-provider",
  "email-automation",
  "email-outbox",
  "notification-transport",
  "cover-provider",
  "ai-provider",
  "ai-scenario",
  "cover-settings",
  "archive-settings",
  "achievement-settings",
  "toast-settings",
  "collection-settings",
  "seasonal-skins",
  "achievement",
  "quiz",
  "tier-list",
  "quiz-question-template",
  "franchise",
  "media-item",
  "tag",
  "review",
  "collection",
  "job",
  "job-run",
  "bug-report",
  "genre-request",
  "platform-request",
  "creator-request",
  "creator",
  "data-export",
  "reputation-settings",
] as const;

export const ACTIVITY_ACTIONS = [
  "domain-event.dispatch.failed",
  "admin.login",
  "admin.login.failed",
  "admin.logout",
  "admin.password.changed",
  "author.login",
  "author.login.failed",
  "author.registration.submitted",
  "author.registration.verified",
  "author.registration.approved",
  "author.registration.rejected",
  "author.registration-settings.updated",
  "author.password.changed",
  "author.email.changed",
  "author.session.revoked",
  "author.external.linked",
  "author.external.unlinked",
  "author.accounts.merge.failed",
  "author.avatar.updated",
  "author.avatar.removed",
  "author.display-name.updated",
  "email-provider.saved",
  "email-provider.enabled",
  "email-provider.disabled",
  "email-provider.tested",
  "email-provider.retry-requested",
  "email-automation.updated",
  "email-outbox.retry-requested",
  "notification-transport.updated",
  "notification-transport.enabled",
  "notification-transport.disabled",
  "notification-transport.tested",
  "notification-transport.routes.updated",
  "toast-settings.updated",
  "collection-settings.updated",
  "seasonal-skins.updated",
  "author-token.created",
  "author-token.revoked",
  "author-token.restored",
  "author-token.deleted",
  "media.created",
  "media.updated",
  "media.tags.updated",
  "tag.renamed",
  "media.deleted",
  "media.submitted",
  "media.withdrawn",
  "media.published",
  "media.unpublished",
  "media.creator-images-reconcile",
  "media.cover-reconcile.issue",
  "media.cover-reconcile.restored",
  "media.cover-reconcile.completed",
  "media.cover-upload.failed",
  "media.cover-thumbnail.failed",
  "media.cover-thumbnail.recovered",
  "media.metadata-backfill.failed",
  "media.metadata-backfill.completed",
  "media.metadata-refresh.failed",
  "media.genres.unmapped",
  "media.platforms.unmapped",
  "media.parts.sync-conflict",
  "entry.pseudonym-applied",
  "entry.pseudonym-cleared",
  "creator.created",
  "creator.updated",
  "creator.name-localized",
  "creator.name-localization-reset",
  "creator.deleted",
  "creator-reference.created",
  "creator-reference.updated",
  "creator-reference.deleted",
  "creator-request.metadata-invalid",
  "creator-request.detected",
  "creator-request.resolved",
  "creator-request.auto-skipped",
  "creator-mapping.reopened",
  "media.creators-backfill.completed",
  "creator.fantlab-sync.progress",
  "creator.fantlab-sync.completed",
  "media.bgg-creators-backfill.progress",
  "media.bgg-creators-backfill.completed",
  "media.platform-logos-sync.progress",
  "media.platform-logos-sync.completed",
  "media.game-companies-backfill.progress",
  "media.tmdb-companies-backfill.progress",
  "media.tmdb-directors-backfill.progress",
  "media.game-companies-backfill.completed",
  "genre-request.detected",
  "platform-request.detected",
  "genre-request.resolved",
  "platform-request.resolved",
  "genre-request.retry-requested",
  "platform-request.retry-requested",
  "platform-mapping.reopened",
  "platform-exclusion.restored",
  "media.editorial-summary-requested",
  "media.editorial-summary-edited",
  "media.editorial-summary-lock-changed",
  "media-review.approved",
  "media-review.rejected",
  "media-auto-moderation.approved",
  "media-auto-moderation.review-required",
  "review.approved",
  "review.rejected",
  "review.hidden",
  "review.deleted",
  "review.created",
  "review.updated",
  "franchise.created",
  "franchise-review.approved",
  "franchise-review.rejected",
  "franchise.media.removal-requested",
  "franchise.updated",
  "franchise.deleted",
  "franchise.media.attached",
  "franchise.media.suggested",
  "franchise.media.detached",
  "author.created",
  "author.updated",
  "author.blocked",
  "author.unblocked",
  "author.deleted",
  "cover-settings.updated",
  "archive-settings.updated",
  "achievement-settings.updated",
  "achievement.updated",
  "achievement.deleted",
  "achievement.toggled",
  "tier-list.admin-updated",
  "quiz.created",
  "quiz.updated",
  "quiz.deleted",
  "quiz.toggled",
  "quiz.participant-reset",
  "quiz-question-template.created",
  "quiz-question-template.updated",
  "quiz-question-template.deleted",
  "collection.created",
  "collection.updated",
  "collection.deleted",
  "collection.published",
  "collection.unpublished",
  "auth-provider-settings.updated",
  "cover-providers.updated",
  "book-provider.normalized-metadata.enabled",
  "cover-provider-image-relay.updated",
  "cover-provider-credentials.updated",
  "ai-provider.settings.updated",
  "ai-provider.credentials.updated",
  "ai-provider.tested",
  "ai-scenario.created",
  "ai-scenario.deleted",
  "ai-scenario.updated",
  "job.created",
  "job.deleted",
  "job.updated",
  "job.priority-changed",
  "job.enabled",
  "job.disabled",
  "job-run.manual-requested",
  "job-run.retry-requested",
  "job-run.resumed",
  "job-run.cancelled",
  "media.genre-series-backfill.completed",
  "bug-report.created",
  "bug-report.new",
  "bug-report.reviewing",
  "bug-report.confirmed",
  "bug-report.fixed",
  "bug-report.rejected",
  "data-export.created",
  "data-export.ready",
  "data-export.failed",
  "data-export.downloaded",
  "data-export.expired",
  "data-export.retry-requested",
  "data-export.cancelled",
  "reputation.settings.updated",
  "reputation.initialization.requested",
  "reputation.disabled",
] as const;

export type ActivityActorType = (typeof ACTIVITY_ACTOR_TYPES)[number];
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];
export type ActivitySeverity = (typeof ACTIVITY_SEVERITIES)[number];
export type ActivityEntityType = (typeof ACTIVITY_ENTITY_TYPES)[number];
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

export const ACTIVITY_ACTOR_TYPE_LABELS = {
  admin: "Админ",
  author: "Автор",
  system: "Система",
} satisfies Record<ActivityActorType, string>;

export const ACTIVITY_STATUS_LABELS = {
  success: "Успешно",
  failure: "Ошибка",
} satisfies Record<ActivityStatus, string>;

export const ACTIVITY_SEVERITY_LABELS = {
  info: "Инфо",
  warning: "Важно",
  critical: "Критично",
} satisfies Record<ActivitySeverity, string>;

export const ACTIVITY_ENTITY_TYPE_LABELS = {
  "access-profile": "Профиль доступа",
  author: "Автор",
  "author-token": "Токен автора",
  "author-account": "Аккаунт автора",
  "author-registration-settings": "Настройки регистрации авторов",
  "email-provider": "Email-провайдер",
  "email-automation": "Автоматизация email",
  "email-outbox": "Очередь email",
  "notification-transport": "Транспорт уведомлений",
  "cover-provider": "Провайдер обложек",
  "ai-provider": "AI-провайдер",
  "ai-scenario": "AI-сценарий",
  "cover-settings": "Настройки обложек",
  "archive-settings": "Настройки архива",
  "achievement-settings": "Настройки ачивок",
  "toast-settings": "Настройки уведомлений",
  "collection-settings": "Настройки подборок",
  "seasonal-skins": "Сезонное оформление",
  achievement: "Ачивка",
  quiz: "Квиз",
  "tier-list": "Тир-лист",
  "quiz-question-template": "Шаблон вопроса квиза",
  franchise: "Серия",
  "media-item": "Запись",
  review: "Рецензия",
  collection: "Подборка",
  job: "Фоновая задача",
  "job-run": "Запуск фоновой задачи",
  "bug-report": "Багрепорт",
  "genre-request": "Заявка на жанр",
  "platform-request": "Заявка на платформу",
  "creator": "Создатель",
  "creator-request": "Заявка на создателя",
  "data-export": "Экспорт данных",
  "reputation-settings": "Уровни и доверие",
  "tag": "Тег",
} satisfies Record<ActivityEntityType, string>;

export const ACTIVITY_ACTION_LABELS = {
  "admin.login": "Вход админа",
  "admin.login.failed": "Неудачный вход админа",
  "admin.logout": "Выход админа",
  "admin.password.changed": "Смена пароля админа",
  "author.login": "Вход автора",
  "author.login.failed": "Неудачный вход автора",
  "author.registration.submitted": "Регистрация автора отправлена",
  "author.registration.verified": "Email автора подтверждён",
  "author.registration.approved": "Регистрация автора одобрена",
  "author.registration.rejected": "Регистрация автора отклонена",
  "author.registration-settings.updated": "Профиль новых авторов изменён",
  "author.password.changed": "Пароль автора изменён",
  "author.email.changed": "Email автора изменён",
  "author.session.revoked": "Сессия автора отозвана",
  "author.external.linked": "Внешний способ входа подключён",
  "author.external.unlinked": "Внешний способ входа отключён",
  "author.accounts.merge.failed": "Ошибка объединения аккаунтов",
  "author.avatar.updated": "Аватар автора обновлён",
  "author.avatar.removed": "Аватар автора удалён",
  "author.display-name.updated": "Отображаемое имя автора изменено",
  "email-provider.saved": "Email-провайдер сохранён",
  "email-provider.enabled": "Email-провайдер включён",
  "email-provider.disabled": "Email-провайдер выключен",
  "email-provider.tested": "Email-провайдер проверен",
  "email-provider.retry-requested": "Повтор отправки email запрошен",
  "email-automation.updated": "Автоматизация email изменена",
  "email-outbox.retry-requested": "Повтор email запрошен",
  "notification-transport.updated": "Транспорт уведомлений изменён",
  "notification-transport.enabled": "Транспорт уведомлений включён",
  "notification-transport.disabled": "Транспорт уведомлений выключен",
  "notification-transport.tested": "Транспорт уведомлений проверен",
  "notification-transport.routes.updated": "Маршрутизация уведомлений изменена",
  "author-token.created": "Токен автора создан",
  "author-token.revoked": "Токен автора отозван",
  "author-token.restored": "Токен автора восстановлен",
  "author-token.deleted": "Токен автора удален",
  "media.created": "Запись создана",
  "media.updated": "Запись изменена",
  "media.tags.updated": "Теги записи изменены",
  "tag.renamed": "Тег переименован",
  "media.deleted": "Запись удалена",
  "media.submitted": "Запись отправлена на модерацию",
  "media.withdrawn": "Заявка записи отозвана",
  "media.published": "Запись опубликована",
  "media.unpublished": "Запись снята с публикации",
  "media.creator-images-reconcile": "Проверка изображений создателей",
  "media.cover-reconcile.issue": "Результат проверки обложки",
  "media.cover-reconcile.restored": "Обложка восстановлена",
  "media.cover-reconcile.completed": "Проверка обложек завершена",
  "media.cover-upload.failed": "Обложка записи не загружена",
  "media.cover-thumbnail.failed": "Миниатюра обложки не создана",
  "media.cover-thumbnail.recovered": "Миниатюра обложки восстановлена",
  "media.metadata-backfill.failed": "Метаданные записи не заполнены",
  "media.metadata-backfill.completed": "Заполнение метаданных завершено",
  "media.metadata-refresh.failed": "Метаданные записи не обновлены",
  "media.parts.sync-conflict": "Конфликт частей записи при синхронизации",
  "media.genres.unmapped": "Жанры записи требуют сопоставления",
  "media.platforms.unmapped": "Платформы записи требуют сопоставления",
  "entry.pseudonym-applied": "Выбран псевдоним записи",
  "entry.pseudonym-cleared": "Отменён выбор псевдонима записи",
  "creator.created": "Создатель создан",
  "creator.updated": "Создатель обновлён",
  "creator.name-localized": "Имя персоны локализовано",
  "creator.name-localization-reset": "Запрошена повторная локализация имён",
  "creator.deleted": "Создатель удалён",
  "creator-reference.created": "Справочник создателей создан",
  "creator-reference.updated": "Справочник создателей обновлён",
  "creator-reference.deleted": "Справочник создателей удалён",
  "creator-request.metadata-invalid": "Некорректные данные создателей пропущены",
  "creator-request.detected": "Обнаружен неизвестный создатель",
  "creator-request.resolved": "Принято решение по создателю",
  "creator-request.auto-skipped": "Заявка на создателя оставлена на ручной разбор",
  "creator-mapping.reopened": "Создатель возвращён на апрув",
  "media.creators-backfill.completed": "Импорт создателей завершён",
  "creator.fantlab-sync.progress": "Синхронизация создателя с FantLab",
  "creator.fantlab-sync.completed": "Пакет синхронизации FantLab завершён",
  "media.bgg-creators-backfill.progress": "Импорт участников настолки BGG",
  "media.bgg-creators-backfill.completed": "Пакет импорта создателей BGG завершён",
  "media.platform-logos-sync.progress": "Синхронизация логотипов платформ",
  "media.platform-logos-sync.completed": "Синхронизация логотипов платформ завершена",
  "media.game-companies-backfill.progress": "Импорт организаций игр",
  "media.tmdb-directors-backfill.progress": "Перенос режиссёров фильмов TMDB",
  "media.tmdb-companies-backfill.progress": "Перенос компаний фильмов TMDB",
  "media.game-companies-backfill.completed": "Импорт организаций игр завершён",
  "genre-request.detected": "Обнаружен неизвестный жанр",
  "platform-request.detected": "Обнаружена неизвестная платформа",
  "genre-request.resolved": "Принято решение по жанру",
  "platform-request.resolved": "Принято решение по платформе",
  "genre-request.retry-requested": "Повторное применение жанра запрошено",
  "platform-request.retry-requested": "Повторное применение платформы запрошено",
  "platform-mapping.reopened": "Вариант платформы возвращён в заявки",
  "platform-exclusion.restored": "Исключённая платформа возвращена в заявки",
  "media.editorial-summary-requested": "Генерация справки запрошена",
  "media.editorial-summary-edited": "Справка отредактирована",
  "media.editorial-summary-lock-changed": "Защита справки изменена",
  "media-review.approved": "Заявка записи одобрена",
  "media-review.rejected": "Заявка записи отклонена",
  "media-auto-moderation.approved": "Запись одобрена автоматически",
  "media-auto-moderation.review-required": "Запись оставлена на ручную модерацию",
  "review.approved": "Рецензия одобрена",
  "review.rejected": "Рецензия отклонена",
  "review.hidden": "Рецензия скрыта",
  "review.deleted": "Рецензия удалена",
  "review.created": "Рецензия создана",
  "review.updated": "Рецензия изменена",
  "franchise.created": "Серия создана",
  "franchise-review.approved": "Заявка серии одобрена",
  "franchise-review.rejected": "Заявка серии отклонена",
  "franchise.media.removal-requested": "Заявка на отвязку серии отправлена",
  "franchise.updated": "Серия изменена",
  "franchise.deleted": "Серия удалена",
  "franchise.media.attached": "Серия добавлена к записи",
  "franchise.media.suggested": "Связь серии предложена",
  "franchise.media.detached": "Запись убрана из серии",
  "author.created": "Автор создан",
  "author.updated": "Автор изменен",
  "author.blocked": "Автор заблокирован",
  "author.unblocked": "Автор разблокирован",
  "author.deleted": "Автор удален",
  "cover-settings.updated": "Настройки обложек изменены",
  "archive-settings.updated": "Настройки архива изменены",
  "achievement-settings.updated": "Настройки ачивок изменены",
  "toast-settings.updated": "Настройки уведомлений изменены",
  "collection-settings.updated": "Настройки подборок изменены",
  "seasonal-skins.updated": "Настройки сезонного оформления изменены",
  "achievement.updated": "Ачивка изменена",
  "achievement.deleted": "Ачивка удалена",
  "achievement.toggled": "Ачивка включена или выключена",
  "tier-list.admin-updated": "Администрирование тир-листов",
  "quiz.created": "Квиз создан",
  "quiz.updated": "Квиз изменён",
  "quiz.deleted": "Квиз удалён",
  "quiz.toggled": "Квиз включён или отключён",
  "quiz.participant-reset": "Прогресс участника квиза сброшен",
  "quiz-question-template.created": "Шаблон вопроса квиза создан",
  "quiz-question-template.updated": "Шаблон вопроса квиза изменён",
  "quiz-question-template.deleted": "Шаблон вопроса квиза удалён",
  "collection.created": "Подборка создана",
  "collection.updated": "Подборка изменена",
  "collection.deleted": "Подборка удалена",
  "collection.published": "Подборка опубликована",
  "collection.unpublished": "Подборка снята с публикации",
  "auth-provider-settings.updated": "Настройки провайдера входа изменены",
  "cover-providers.updated": "Провайдеры обложек изменены",
  "domain-event.dispatch.failed": "Ошибка обработки доменного события",
  "book-provider.normalized-metadata.enabled": "Включены нормализованные метаданные книг",
  "cover-provider-image-relay.updated": "Загрузка изображений провайдера изменена",
  "cover-provider-credentials.updated": "Авторизация провайдера сохранена",
  "ai-provider.settings.updated": "Настройки AI-провайдера изменены",
  "ai-provider.credentials.updated": "Авторизация AI-провайдера сохранена",
  "ai-provider.tested": "AI-провайдер проверен",
  "ai-scenario.created": "AI-сценарий создан",
  "ai-scenario.deleted": "AI-сценарий удалён",
  "ai-scenario.updated": "AI-сценарий изменён",
  "job.created": "Фоновая задача создана",
  "job.deleted": "Расписание фоновой задачи удалено",
  "job.updated": "Фоновая задача изменена",
  "job.priority-changed": "Приоритет задачи изменён",
  "job.enabled": "Фоновая задача включена",
  "job.disabled": "Фоновая задача выключена",
  "job-run.manual-requested": "Ручной запуск фоновой задачи запрошен",
  "job-run.retry-requested": "Повтор фоновой задачи запрошен",
  "job-run.resumed": "Пауза фоновой задачи снята",
  "job-run.cancelled": "Запуск фоновой задачи отменён",
  "media.genre-series-backfill.completed": "Серии привязаны по жанрам записей",
  "bug-report.created": "Багрепорт создан",
  "bug-report.new": "Багрепорт возвращён в новые",
  "bug-report.reviewing": "Багрепорт взят в работу",
  "bug-report.confirmed": "Баг подтверждён",
  "bug-report.fixed": "Баг исправлен",
  "bug-report.rejected": "Багрепорт отклонён",
  "data-export.created": "Экспорт создан",
  "data-export.ready": "Экспорт готов",
  "data-export.failed": "Экспорт завершился ошибкой",
  "data-export.downloaded": "Экспорт скачан",
  "data-export.expired": "Срок экспорта истёк",
  "data-export.retry-requested": "Повтор экспорта запрошен",
  "data-export.cancelled": "Экспорт отменён",
  "reputation.settings.updated": "Настройки уровней и доверия изменены",
  "reputation.initialization.requested": "Расчёт уровней и доверия запущен",
  "reputation.disabled": "Начисление уровней и доверия приостановлено",
} satisfies Record<ActivityAction, string>;

const SECURITY_ACTIVITY_ACTIONS = new Set<ActivityAction>([
  "auth-provider-settings.updated",
  "admin.login",
  "admin.login.failed",
  "admin.logout",
  "admin.password.changed",
  "author.login",
  "author.login.failed",
  "author.registration.submitted",
  "author.registration.verified",
  "author.registration.approved",
  "author.registration.rejected",
  "author.registration-settings.updated",
  "author.password.changed",
  "author.email.changed",
  "author.session.revoked",
  "author.external.linked",
  "author.external.unlinked",
  "author.accounts.merge.failed",
  "email-provider.saved",
  "email-provider.enabled",
  "email-provider.disabled",
  "email-provider.tested",
  "email-provider.retry-requested",
  "email-automation.updated",
  "email-outbox.retry-requested",
  "notification-transport.updated",
  "notification-transport.enabled",
  "notification-transport.disabled",
  "notification-transport.tested",
  "ai-provider.credentials.updated",
  "ai-provider.tested",
  "author-token.created",
  "author-token.revoked",
  "author-token.restored",
  "author-token.deleted",
  "author.password.changed",
  "author.email.changed",
  "author.session.revoked",
  "author.external.linked",
  "author.external.unlinked",
  "author.accounts.merge.failed",
]);

const CRITICAL_ACTIVITY_ACTIONS = new Set<ActivityAction>([
  "admin.password.changed",
  "author-token.revoked",
  "author-token.deleted",
  "media.deleted",
  "review.deleted",
  "franchise.deleted",
  "collection.deleted",
  "author.blocked",
  "author.deleted",
  "cover-provider-credentials.updated",
  "auth-provider-settings.updated",
  "ai-provider.credentials.updated",
]);

const SECRET_KEY_PARTS = [
  "authorization",
  "cookie",
  "credential",
  "encryptedpayload",
  "password",
  "secret",
  "session",
  "token",
];

export function isActivityActorType(value: string): value is ActivityActorType {
  return ACTIVITY_ACTOR_TYPES.some((actorType) => actorType === value);
}

export function isActivityAction(value: string): value is ActivityAction {
  return ACTIVITY_ACTIONS.some((action) => action === value);
}

export function isActivityEntityType(value: string): value is ActivityEntityType {
  return ACTIVITY_ENTITY_TYPES.some((entityType) => entityType === value);
}

export function isActivitySeverity(value: string): value is ActivitySeverity {
  return ACTIVITY_SEVERITIES.some((severity) => severity === value);
}

export function isActivitySecurityAction(action: ActivityAction) {
  return SECURITY_ACTIVITY_ACTIONS.has(action);
}

export function getDefaultActivitySeverity(input: {
  action: ActivityAction;
  status: ActivityStatus;
}): ActivitySeverity {
  if (CRITICAL_ACTIVITY_ACTIONS.has(input.action)) {
    return "critical";
  }

  if (input.status === "failure") {
    return "warning";
  }

  return "info";
}

export function getActivityActionLabel(action: string) {
  return isActivityAction(action) ? ACTIVITY_ACTION_LABELS[action] : action;
}

export function getActivityEntityTypeLabel(entityType: string | null) {
  return entityType && isActivityEntityType(entityType)
    ? ACTIVITY_ENTITY_TYPE_LABELS[entityType]
    : entityType;
}

export function getCoverActivityDiagnostic(
  action: string,
  metadata: Record<string, unknown> | null,
) {
  if (
    action !== "media.cover-upload.failed" &&
    action !== "media.cover-thumbnail.failed" &&
    action !== "media.cover-thumbnail.recovered"
  ) {
    return null;
  }

  const errorCode = typeof metadata?.errorCode === "string" ? metadata.errorCode : null;
  const source = typeof metadata?.source === "string" ? metadata.source : null;
  const stage = typeof metadata?.stage === "string" ? metadata.stage : null;
  const retryable = typeof metadata?.retryable === "boolean" ? metadata.retryable : null;
  const attempt = typeof metadata?.attempt === "number" ? metadata.attempt : null;
  const errorName = typeof metadata?.errorName === "string" ? metadata.errorName : null;
  const httpStatusCode = typeof metadata?.httpStatusCode === "number"
    ? metadata.httpStatusCode
    : null;
  const requestId = typeof metadata?.requestId === "string" ? metadata.requestId : null;
  const storageCode = typeof metadata?.storageCode === "string" ? metadata.storageCode : null;

  return errorCode || source || stage || retryable !== null || attempt !== null ||
      errorName || httpStatusCode !== null || requestId || storageCode
    ? {
        attempt,
        errorCode,
        errorName,
        httpStatusCode,
        requestId,
        retryable,
        source,
        stage,
        storageCode,
      }
    : null;
}

export function formatActivityLogDate(
  value: Date | string,
  options?: {
    timeZone?: string;
  },
) {
  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short",
    timeStyle: "medium",
    timeZone: options?.timeZone,
  }).format(date);
}

function isSecretMetadataKey(key: string) {
  const normalizedKey = key.replace(/[^a-z0-9]/gi, "").toLowerCase();

  return SECRET_KEY_PARTS.some((secretKeyPart) => normalizedKey.includes(secretKeyPart));
}

function sanitizeMetadataValue(value: unknown, depth: number): unknown {
  if (depth > 4) {
    return "[truncated]";
  }

  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMetadataValue(item, depth + 1));
  }

  if (typeof value === "object") {
    return sanitizeActivityLogMetadata(value as Record<string, unknown>, depth + 1);
  }

  return String(value);
}

export function sanitizeActivityLogMetadata(
  metadata: Record<string, unknown> | null | undefined,
  depth = 0,
): Record<string, unknown> | null {
  if (!metadata) {
    return null;
  }

  const sanitizedEntries = Object.entries(metadata)
    .filter(([key]) => !isSecretMetadataKey(key))
    .map(([key, value]) => [key, sanitizeMetadataValue(value, depth)] as const)
    .filter(([, value]) => value !== undefined);

  return sanitizedEntries.length > 0 ? Object.fromEntries(sanitizedEntries) : null;
}

export type ActivityLogFranchise = {
  id: number;
  title: string;
};

export type FranchiseMediaActivityContext = {
  mediaItem: ActivityLogFranchise | null;
  franchises: ActivityLogFranchise[];
};

function parseActivityLogEntity(value: unknown): ActivityLogFranchise | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const { id, title } = value as Record<string, unknown>;
  const normalizedTitle = typeof title === "string" ? title.trim() : "";

  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 && normalizedTitle
    ? { id, title: normalizedTitle }
    : null;
}

export function getActivityLogFranchises(
  metadata: Record<string, unknown> | null | undefined,
): ActivityLogFranchise[] {
  const franchises = metadata?.franchises;

  if (!Array.isArray(franchises)) {
    return [];
  }

  const seenIds = new Set<number>();

  return franchises.flatMap((franchise) => {
    const parsedFranchise = parseActivityLogEntity(franchise);

    if (!parsedFranchise || seenIds.has(parsedFranchise.id)) {
      return [];
    }

    seenIds.add(parsedFranchise.id);

    return [parsedFranchise];
  });
}

export function getFranchiseMoveDestination(input: {
  action: string;
  metadata: Record<string, unknown> | null | undefined;
}) {
  if (input.action !== "franchise.updated") {
    return null;
  }

  return parseActivityLogEntity(input.metadata?.destinationFranchise);
}

export function getFranchiseMediaActivityContext(input: {
  action: string;
  entityId: number | null;
  entityLabel: string | null;
  entityType: string | null;
  metadata: Record<string, unknown> | null | undefined;
}): FranchiseMediaActivityContext | null {
  if (!input.action.startsWith("franchise.media.")) {
    return null;
  }

  const canonicalMediaItem = parseActivityLogEntity(input.metadata?.mediaItem);
  const legacyMediaItem = parseActivityLogEntity({
    id: input.metadata?.mediaItemId,
    title: input.metadata?.mediaItemTitle,
  });
  const entityMediaItem = input.entityType === "media-item"
    ? parseActivityLogEntity({ id: input.entityId, title: input.entityLabel })
    : null;
  const franchises = getActivityLogFranchises(input.metadata);
  const entityFranchise = input.entityType === "franchise"
    ? parseActivityLogEntity({ id: input.entityId, title: input.entityLabel })
    : null;

  if (entityFranchise && !franchises.some((franchise) => franchise.id === entityFranchise.id)) {
    franchises.push(entityFranchise);
  }

  return {
    mediaItem: canonicalMediaItem ?? legacyMediaItem ?? entityMediaItem,
    franchises,
  };
}
