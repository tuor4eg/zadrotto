const ROOT = "/api/collection-imports";

export const ERRORS: Record<string, string> = {
  "invalid-origin": "Сервер отклонил адрес страницы. Откройте импорт с основного адреса Гикотеки.",
  not_ready: "Результаты ещё готовятся.",
  not_active: "Задача уже завершилась или была отменена.",
  not_retryable: "Повторить можно только задачу, завершившуюся ошибкой.",
  "invalid-selection": "Выбор записей устарел или содержит недопустимые значения. Обновите страницу.",
  "import-already-confirmed": "Эта коллекция уже отправлена на импорт.",
  "nothing-selected": "Выберите хотя бы одну запись.",
  "invalid-url": "Укажите ссылку на публичный профиль Кинопоиска.",
  active_import: "У вас уже есть активный импорт.",
  disabled: "Запуск импорта сейчас отключён.",
  private_profile: "Профиль Кинопоиска закрыт.",
  authorization_required: "Кинопоиск запрашивает вход. Проверьте, что профиль открыт.",
  captcha: "Кинопоиск показал CAPTCHA. Попробуйте позже.",
  network_error: "Не удалось связаться с Кинопоиском.",
  "collection-too-large": "В коллекции больше 10 000 записей.",
  incomplete_collection: "Список изменился во время загрузки или получен не полностью.",
  not_found: "Задача недоступна или срок хранения истёк.",
  "authorization-required": "Войдите в профиль, чтобы продолжить.",
};

export async function importRequest<T>(path = "", init?: RequestInit): Promise<T> {
  const response = await fetch(ROOT + path, { cache: "no-store", ...init });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(ERRORS[body?.error ?? ""] ?? "Не удалось выполнить запрос. Попробуйте ещё раз.");
  }
  return response.json() as Promise<T>;
}

