export const MOSCOW_UTC_OFFSET_HOURS = 3;
const DATE_TIME_LOCAL_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function formatMoscowDateTimeLocal(value?: Date | null) {
  if (!value) return "";

  const moscowTime = new Date(value.getTime() + MOSCOW_UTC_OFFSET_HOURS * 60 * 60_000);
  return moscowTime.toISOString().slice(0, 16);
}

export function parseMoscowDateTimeLocal(value: FormDataEntryValue | null) {
  const dateTime = String(value ?? "");
  if (!DATE_TIME_LOCAL_PATTERN.test(dateTime)) return new Date(Number.NaN);

  const parsed = new Date(`${dateTime}:00+03:00`);
  if (Number.isNaN(parsed.getTime()) || formatMoscowDateTimeLocal(parsed) !== dateTime) {
    return new Date(Number.NaN);
  }
  return parsed;
}
