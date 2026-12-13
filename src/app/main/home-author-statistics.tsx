"use client";

import { CalendarRange, ChartNoAxesColumn } from "lucide-react";
import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { ArchiveSelect } from "@/components/ui/archive-select";
import type { MediaTypeOption } from "@/lib/media/types";
import { formatScore, RATING_SCORE_VALUES } from "@/lib/ratings/score";
import { getRatingTone, LIGHT_SURFACE_RATING_TEXT_TONE_CLASS_NAMES } from "@/lib/ratings/tone";

export type HomeAuthorStatisticsData = {
  releaseYearDistribution: { count: number; year: number }[];
  releaseYearMediaTypeDistribution: { count: number; mediaType: string; year: number }[];
  scoreDistribution: { ratingsCount: number; score: number }[];
  scoreMediaTypeDistribution: { mediaType: string; ratingsCount: number; score: number }[];
};

type ReleaseYearItem = HomeAuthorStatisticsData["releaseYearDistribution"][number];

function DraggableTimeline({ children }: { children: ReactNode }) {
  const dragRef = useRef<{
    edgeDirection: -1 | 1 | null;
    pointerId: number;
    startScrollLeft: number;
    startX: number;
  } | null>(null);

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0) return;

    dragRef.current = {
      edgeDirection: null,
      pointerId: event.pointerId,
      startScrollLeft: event.currentTarget.scrollLeft,
      startX: event.clientX,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - drag.startX;
    if (drag.edgeDirection === null && deltaX !== 0) {
      drag.edgeDirection = drag.startScrollLeft === 0 && deltaX < 0 ? -1 : 1;
    }
    event.currentTarget.scrollLeft = drag.startScrollLeft - deltaX * (drag.edgeDirection ?? 1);
  }

  function finishPointerDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <div
      className="relative min-w-0 cursor-grab overflow-x-auto pb-1 [direction:rtl] [scrollbar-width:none] active:cursor-grabbing [&::-webkit-scrollbar]:hidden"
      onPointerCancel={finishPointerDrag}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointerDrag}
    >
      {children}
    </div>
  );
}

export function fillReleaseYearTimeline(items: ReleaseYearItem[]) {
  if (items.length === 0) return [];

  const countsByYear = new Map(items.map((item) => [item.year, item.count]));
  const firstYear = Math.min(...countsByYear.keys());
  const lastYear = Math.max(...countsByYear.keys());

  return Array.from({ length: lastYear - firstYear + 1 }, (_, index) => {
    const year = firstYear + index;
    return { count: countsByYear.get(year) ?? 0, year };
  });
}

export function getCountAxisTicks(maximumCount: number) {
  if (maximumCount <= 0) return [0, 1];

  const roughStep = maximumCount / 3;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalizedStep = roughStep / magnitude;
  const niceStep = Math.max(1, (
    normalizedStep <= 1 ? 1
      : normalizedStep <= 2 ? 2
        : normalizedStep <= 5 ? 5
          : 10
  ) * magnitude);
  const scaleMaximum = Math.ceil(maximumCount / niceStep) * niceStep;

  return Array.from(
    { length: Math.round(scaleMaximum / niceStep) + 1 },
    (_, index) => index * niceStep,
  );
}

export function getReleaseYearAxisLabel(
  year: number,
  index: number,
  totalYears: number,
  lastYear: number,
) {
  if (index === totalYears - 1) return year;
  if (lastYear - year < 3) return null;

  return index === 0 || year % 10 === 0 ? year : null;
}

function RatingsByReleaseYearBars({
  items,
}: {
  items: HomeAuthorStatisticsData["releaseYearDistribution"];
}) {
  if (items.length === 0) {
    return (
      <div className="grid min-h-44 place-items-center text-center font-mono text-xs text-stone-500">
        Пока нет оценённых записей с годом выпуска.
      </div>
    );
  }

  const timelineItems = fillReleaseYearTimeline(items);
  const lastTimelineYear = timelineItems.at(-1)?.year ?? 0;
  const maximumCount = Math.max(1, ...items.map(({ count }) => count));
  const yTicks = getCountAxisTicks(maximumCount);
  const scaleMaximum = yTicks.at(-1) ?? maximumCount;
  const description = items.map(({ count, year }) => `${year}: ${count}`).join("; ");
  const gridStyle = {
    "--year-column-count": timelineItems.length,
    "--year-desktop-width": `${Math.max(100, timelineItems.length * 2)}%`,
    "--year-mobile-width": `max(100%, ${timelineItems.length * 10}px)`,
  } as CSSProperties;

  return (
    <div
      aria-label={`Количество оценённых записей по годам выпуска. ${description}`}
      className="flex min-w-0 items-start md:block"
      role="img"
    >
      <div aria-hidden="true" className="relative h-44 w-max shrink-0 pr-1 md:hidden">
        <span className="invisible font-mono text-[8px] font-medium tabular-nums">{scaleMaximum}</span>
        <div className="absolute inset-x-0 bottom-0 top-6 border-r border-stone-500/15">
          {yTicks.map((tick) => (
            <span
              key={tick}
              className={`absolute left-0 font-mono text-[8px] font-medium leading-none tabular-nums text-stone-700/85 ${tick === 0 ? "-translate-y-1/2" : "translate-y-1/2"}`}
              style={{ bottom: `${(tick / scaleMaximum) * 100}%` }}
            >
              {tick}
            </span>
          ))}
        </div>
      </div>
      <div className="relative min-w-0 flex-1">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-6 h-[calc(11rem-1.5rem)] md:hidden">
          {yTicks.map((tick) => (
            <span
              key={tick}
              className="absolute inset-x-0 border-t border-stone-500/10"
              style={{ bottom: `${(tick / scaleMaximum) * 100}%` }}
            />
          ))}
        </div>
        <DraggableTimeline>
          <div
            className="grid h-44 min-w-0 w-[var(--year-mobile-width)] grid-cols-[repeat(var(--year-column-count),minmax(0,1fr))] items-end gap-px pr-3 pt-6 [direction:ltr] sm:gap-1 lg:w-[var(--year-desktop-width)] lg:gap-px"
            style={gridStyle}
          >
            {timelineItems.map(({ count, year }) => {
              const heightPercent = count > 0 ? Math.max(3, (count / scaleMaximum) * 100) : 0;

              return (
                <div key={year} className={`flex h-full min-w-0 flex-col justify-end text-center ${count > 0 ? "group/year-bar hover:z-10" : ""}`}>
                  <span
                    className={`relative mx-auto block w-full max-w-8 rounded-t-sm transition-colors duration-150 group-hover/year-bar:bg-red-800 ${count > 0 ? "bg-red-950/70" : "bg-transparent"}`}
                    style={{ height: `${heightPercent}%` }}
                  >
                    {count > 0 ? (
                      <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 flex -translate-x-1/2 items-baseline gap-1 whitespace-nowrap rounded-sm border border-stone-500/80 bg-[rgb(var(--archive-paper-end))] px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-stone-950 opacity-0 shadow-[0_6px_14px_rgba(28,25,23,0.18)] transition-opacity duration-150 group-hover/year-bar:opacity-100">
                        <span className="font-medium text-stone-500">{year}</span>
                        <span className="tabular-nums">{count}</span>
                      </span>
                    ) : null}
                  </span>
                  <span className="absolute sr-only">{year}: {count}</span>
                </div>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="mt-1 grid min-w-0 w-[var(--year-mobile-width)] grid-cols-[repeat(var(--year-column-count),minmax(0,1fr))] gap-px pr-3 text-center [direction:ltr] sm:gap-1 lg:w-[var(--year-desktop-width)] lg:gap-px"
            style={gridStyle}
          >
            {timelineItems.map(({ year }, index) => (
              <span key={year} className="relative h-3 font-mono text-[9px] font-semibold leading-3 tabular-nums text-stone-600">
                <span className={`absolute top-0 whitespace-nowrap ${index === 0 ? "left-0" : index === timelineItems.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2"}`}>
                  {getReleaseYearAxisLabel(
                  year,
                  index,
                  timelineItems.length,
                  lastTimelineYear,
                  )}
                </span>
              </span>
            ))}
          </div>
        </DraggableTimeline>
      </div>
    </div>
  );
}

function ScoreDistributionBars({
  items,
}: {
  items: HomeAuthorStatisticsData["scoreDistribution"];
}) {
  const distributionByScore = new Map(items.map((item) => [item.score, item.ratingsCount]));
  const maximumCount = Math.max(1, ...items.map((item) => item.ratingsCount));
  const scores = [...RATING_SCORE_VALUES].reverse();

  return (
    <div aria-label="Распределение количества оценок от 1 до 10" className="flex flex-col" role="img">
      <div className="relative grid h-44 shrink-0 grid-cols-10 items-end gap-1 border-b border-stone-400/50 sm:gap-1.5">
        {scores.map((score) => {
          const count = distributionByScore.get(score) ?? 0;
          const heightPercent = count > 0 ? Math.max(3, (count / maximumCount) * 86) : 0;
          const toneClassName = `${LIGHT_SURFACE_RATING_TEXT_TONE_CLASS_NAMES[getRatingTone(score)]} bg-[var(--rating-on-light)]`;

          return (
            <span key={score} className="relative h-full min-w-0">
              <span className="absolute inset-x-0 text-center font-mono text-[10px] font-semibold leading-none tabular-nums text-stone-700" style={{ bottom: `calc(${heightPercent}% + 0.125rem)` }}>
                {count}
              </span>
              <span className={`absolute bottom-0 left-1/2 block w-full max-w-7 -translate-x-1/2 rounded-t-sm ${count > 0 ? toneClassName : "bg-transparent"}`} style={{ height: `${heightPercent}%` }} />
            </span>
          );
        })}
      </div>
      <div className="mt-1 grid grid-cols-10 gap-1 text-center sm:gap-1.5">
        {scores.map((score) => (
          <span key={score} className="font-mono text-[10px] font-semibold leading-none tabular-nums text-stone-950">
            {formatScore(score)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function HomeAuthorStatistics({
  mediaTypes,
  ratingSummary,
  title = "Мои интересы по годам",
}: {
  mediaTypes: readonly MediaTypeOption[];
  ratingSummary: HomeAuthorStatisticsData;
  title?: string;
}) {
  const [selectedMediaType, setSelectedMediaType] = useState("all");
  const mediaTypeItems = ratingSummary.releaseYearMediaTypeDistribution;
  const availableMediaTypeCodes = new Set([
    ...mediaTypeItems.map((item) => item.mediaType),
    ...ratingSummary.scoreMediaTypeDistribution.map((item) => item.mediaType),
  ]);
  const availableMediaTypes = mediaTypes.filter((mediaType) => availableMediaTypeCodes.has(mediaType.code));
  const mediaTypeOptions = [
    { label: "Все типы", value: "all" },
    ...availableMediaTypes.map((mediaType) => ({ label: mediaType.name, value: mediaType.code })),
  ];
  const releaseYearItems = selectedMediaType === "all"
    ? ratingSummary.releaseYearDistribution
    : mediaTypeItems
      .filter((item) => item.mediaType === selectedMediaType)
      .map(({ count, year }) => ({ count, year }));
  const scoreItems = selectedMediaType === "all"
    ? ratingSummary.scoreDistribution
    : ratingSummary.scoreMediaTypeDistribution.filter((item) => item.mediaType === selectedMediaType);

  return (
    <section className="archive-paper archive-panel overflow-hidden p-4 sm:p-5" data-seasonal-surface="statistics" aria-label="Статистика пользователя">
      <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-3 lg:gap-3">
        <div className="min-w-0 lg:col-span-2">
          <div className="mb-3 flex min-h-9 items-baseline justify-between gap-3">
            <h3 className="flex min-w-0 items-center gap-2 media-carrier-font-pc-steam text-2xl leading-none text-stone-900">
              <CalendarRange className="size-5 shrink-0 self-center text-red-950/65" aria-hidden="true" />
              <span>{title}</span>
            </h3>
            <div className="hidden shrink-0 md:block">
              <ArchiveSelect
                ariaLabel="Тип медиа"
                className="w-44"
                onChange={setSelectedMediaType}
                options={mediaTypeOptions}
                triggerClassName="h-auto items-baseline self-baseline pt-0 pb-1.5 leading-none w-full min-w-0"
                value={selectedMediaType}
              />
            </div>
          </div>
          <RatingsByReleaseYearBars items={releaseYearItems} />
        </div>
        <div className="min-w-0 border-t border-stone-400/25 pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <div className="mb-3 flex min-h-9 items-baseline">
            <h3 className="flex min-w-0 items-center gap-2 media-carrier-font-pc-steam text-2xl leading-none text-stone-900">
              <ChartNoAxesColumn className="size-5 shrink-0 text-red-950/65" aria-hidden="true" />
              <span>Распределение оценок</span>
            </h3>
          </div>
          <ScoreDistributionBars items={scoreItems} />
        </div>
      </div>
      <ArchiveSelect
        ariaLabel="Тип медиа"
        className="mt-4 w-full md:hidden"
        onChange={setSelectedMediaType}
        options={mediaTypeOptions}
        triggerClassName="w-full min-w-0"
        value={selectedMediaType}
      />
    </section>
  );
}
