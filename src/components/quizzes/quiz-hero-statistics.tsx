import { Flame, Gamepad2, Trophy } from "lucide-react";

export function QuizHeroStatistics({
  currentCorrectStreak,
  playedCount,
  totalPoints,
}: {
  currentCorrectStreak: number;
  playedCount: number;
  totalPoints: number;
}) {
  const items = [
    {
      icon: Gamepad2,
      label: "Сыграно",
      value: playedCount,
    },
    {
      icon: Trophy,
      label: "Очков",
      value: totalPoints,
    },
    {
      icon: Flame,
      label: "Текущая серия",
      value: currentCorrectStreak,
    },
  ].filter((item) => item.value > 0);

  if (items.length === 0) return null;

  return (
    <dl className="mt-auto grid w-full grid-cols-3 pt-6">
      {items.map((item, index) => {
        const Icon = item.icon;

        return (
          <div
            key={item.label}
            className={`flex min-w-0 flex-col items-center px-1 py-1 text-center sm:px-4 ${index % 3 !== 0 ? "border-l border-stone-400/30" : ""} ${index > 0 ? "sm:border-l sm:border-stone-400/30" : ""}`}
          >
            <Icon className="mb-2 size-5 text-stone-900 sm:size-6" strokeWidth={1.75} aria-hidden="true" />
            <dd className="media-carrier-font-pc-steam text-2xl font-semibold leading-none tabular-nums text-stone-950 sm:text-3xl">
              {item.value.toLocaleString("ru-RU")}
            </dd>
            <dt className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.08em] text-stone-600 sm:text-[9px] sm:tracking-[0.12em]">
              {item.label}
            </dt>
          </div>
        );
      })}
    </dl>
  );
}
