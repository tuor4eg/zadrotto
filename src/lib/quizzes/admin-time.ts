import { MOSCOW_UTC_OFFSET_HOURS } from "../common/moscow-time";

export { formatMoscowDateTimeLocal, parseMoscowDateTimeLocal } from "../common/moscow-time";

const MOSCOW_NOON_UTC_HOUR = 12 - MOSCOW_UTC_OFFSET_HOURS;
const adminQuizDateTimeFormatter = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Moscow",
});

export function formatAdminQuizDateTime(value: Date) {
  return adminQuizDateTimeFormatter.format(value);
}

export function getDefaultQuizPeriod(now = new Date()) {
  const moscowNow = new Date(now.getTime() + MOSCOW_UTC_OFFSET_HOURS * 60 * 60_000);
  const startDayOffset = moscowNow.getUTCHours() < 12 ? 0 : 1;
  const startsAt = new Date(Date.UTC(
    moscowNow.getUTCFullYear(),
    moscowNow.getUTCMonth(),
    moscowNow.getUTCDate() + startDayOffset,
    MOSCOW_NOON_UTC_HOUR,
  ));
  const endsAt = new Date(startsAt);
  endsAt.setUTCDate(endsAt.getUTCDate() + 1);

  return { startsAt, endsAt };
}
