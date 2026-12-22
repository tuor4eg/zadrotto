import type { MediaTypeOption } from "@/lib/media/types";

export function topRatedTypes(types: readonly MediaTypeOption[], distribution: { mediaType: string; ratingsCount: number }[]) {
  const counts = new Map(distribution.map(item => [item.mediaType, item.ratingsCount]));
  return types.map(({ code, name }) => ({ code, name, count: counts.get(code) ?? 0 }))
    .filter(item => item.count > 0)
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
    .slice(0, 3);
}

export function mostStudiedDecade(years: readonly { year: number; count: number }[]) {
  const totals = new Map<number, number>();
  for (const { year, count } of years) {
    const decade = Math.floor(year / 10) * 10;
    totals.set(decade, (totals.get(decade) ?? 0) + count);
  }
  return [...totals].sort(([a, x], [b, y]) => y - x || b - a)[0]?.[0] ?? null;
}

export type ProfileCardData = {
  name: string;
  avatarObjectKey: string | null;
  site: string;
  media: ReturnType<typeof topRatedTypes>;
  averageScore: number | null;
  decade: number | null;
  achievements: { name: string; description: string | null; imageUrl: string | null }[];
};
