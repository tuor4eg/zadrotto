import { BadgeCheck, ChartColumnIncreasing, Trophy } from "lucide-react"

export function AuthorAchievementHeroStats({
  completedCount,
  earnedCount,
  inProgressCount,
}: {
  completedCount: number
  earnedCount: number
  inProgressCount: number
}) {
  const items = [
    {
      icon: Trophy,
      label: "Получено",
      value: earnedCount,
    },
    {
      icon: BadgeCheck,
      label: "Завершено",
      value: completedCount,
    },
    {
      icon: ChartColumnIncreasing,
      label: "В процессе",
      value: inProgressCount,
    },
  ] as const

  return (
    <dl className="mt-6 flex w-fit items-stretch sm:mt-8">
      {items.map((item, index) => {
        const Icon = item.icon

        return (
          <div
            key={item.label}
            className={`flex w-24 shrink-0 flex-col items-center px-1 py-1 text-center sm:w-32 sm:px-4 ${index > 0 ? "border-l border-stone-400/30" : ""}`}
          >
            <Icon className="mb-2 size-5 text-stone-900 sm:size-6" strokeWidth={1.75} aria-hidden="true" />
            <dd className="media-carrier-font-pc-steam text-2xl font-semibold leading-none tabular-nums text-stone-950 sm:text-3xl">
              {item.value.toLocaleString("ru-RU")}
            </dd>
            <dt className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.08em] text-stone-600 sm:text-[9px] sm:tracking-[0.12em]">
              {item.label}
            </dt>
          </div>
        )
      })}
    </dl>
  )
}
