import type { FeedItem } from "@/lib/feed/model";

const dateFormatter = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow",
});
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Moscow",
});

export function formatFeedEventDate(at: string) { return dateFormatter.format(new Date(at)); }

export function groupFeedItemsByDay(items: readonly FeedItem[]) {
  const groups = new Map<string, { day: string; label: string; items: FeedItem[] }>();
  for (const item of items) {
    const parts = dayFormatter.formatToParts(new Date(item.cursor.at));
    const day = ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value).join("-");
    let group = groups.get(day);
    if (!group) {
      group = { day, label: formatFeedEventDate(item.cursor.at), items: [] };
      groups.set(day, group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
}

const pluralRules = new Intl.PluralRules("ru-RU");

export function getFeedEventText(item: FeedItem) {
  const actorName = item.actorName;
  if ((item.kind === "media" || item.kind === "wanted") && item.groupedMedia) {
    const count = item.groupTotal ?? item.groupedMedia.length;
    const category = pluralRules.select(count);
    const label = category === "one" ? "запись" : category === "few" ? "записи" : "записей";
    const action = actorName ? " добавил" : (category === "one" ? "В архив добавлена" : "В архив добавлено");
    return { actorName, suffix: `${action} ${count} ${label}${item.kind === "wanted" ? " в желаемое" : ""}` };
  }
  let suffix: string;
  switch (item.kind) {
    case "tier-list": suffix = actorName ? " опубликовал тир-лист" : "Опубликован тир-лист"; break;
    case "media": suffix = actorName ? " добавил запись" : "В архив добавлена запись"; break;
    case "series": suffix = actorName ? " добавил новую серию" : "В архив добавлена новая серия"; break;
    case "review": suffix = actorName ? " добавил рецензию" : "Добавлена рецензия"; break;
    case "collection": return actorName ? { actorName, suffix: " опубликовал подборку" } : { actorName: "Редакция", suffix: " добавила новую подборку" };
    case "rating": suffix = actorName ? " поставил оценку" : "Поставлена оценка"; break;
    case "achievement": suffix = actorName ? " получил ачивку" : "Получена ачивка"; break;
    case "wanted": suffix = actorName ? " добавил в желаемое" : "Запись добавлена в желаемое"; break;
  }
  return { actorName, suffix };
}

export function describeFeedEvent(item: FeedItem) {
  const { actorName, suffix } = getFeedEventText(item);
  return `${actorName ?? ""}${suffix}`;
}
