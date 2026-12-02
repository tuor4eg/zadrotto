const messages: Record<string, string> = {
  "invalid-music-work": "Проверьте исходный релиз и состав произведения. Можно подтвердить до 50 официальных альбомов.",
  "music-work-unavailable": "Не удалось получить релизы из MusicBrainz. Попробуйте ещё раз.",
  "music-work-conflict": "Один из релизов уже входит в опубликованное произведение.",
  "music-work-pending": "Один из релизов уже входит в неопубликованную запись.",
  "music-work-protected-release": "У релиза есть оценки или рецензии. Его нельзя исключить.",
  "author-rate-limit": "Слишком много запросов. Попробуйте позже.",
  "provider-rate-limit": "MusicBrainz пока не принимает новые запросы. Попробуйте позже.",
};

export function getMusicBrainzWorkErrorMessage(code: string) {
  return messages[code] ?? messages["music-work-unavailable"];
}
