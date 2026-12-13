"use client"

import Image from "next/image"
import { BadgeCheck, LockKeyhole, Trophy } from "lucide-react"
import { CarouselArrowButton } from "@/components/archive/carousel-arrow-button"
import { useEffect, useRef, useState } from "react"

import type { AchievementRarity } from "@/lib/achievements/model"
import {
  ACHIEVEMENT_CARD_IMAGE_PX,
  formatAchievementAwardedAt,
} from "@/lib/achievements/showcase"

const SWIPE_THRESHOLD_PX = 40

export type AchievementAwardedLevel = {
  awardedAt: Date | string
  description: string | null
  imageUrl: string | null
  level: number
  name: string
  rarity: AchievementRarity
  showcaseBackgroundImageUrl: string | null
}

export type AchievementShowcaseItem = {
  awardedAt: Date | string | null
  awardedLevels: AchievementAwardedLevel[]
  awardedThreshold: number | null
  code: string
  currentValue: number
  progressAvailable?: boolean
  description: string | null
  highestAwardedLevel: number | null
  imageUrl: string | null
  levelCount: number
  mechanic: string
  name: string
  nextLevel: number | null
  nextThreshold: number | null
  params: Record<string, unknown>
  rarity: AchievementRarity
  showcaseBackgroundImageUrl: string | null
}

type AchievementCardSlide = {
  awardedAt: Date | string | null
  description: string | null
  imageUrl: string | null
  level: number | null
  name: string
  showProgress: boolean
}

function formatLevel(item: { level: number | null; levelCount: number }) {
  if (item.levelCount <= 1) return null
  return item.level ? `ур.${item.level}` : null
}

function hasVisibleProgress(threshold: number | null): threshold is number {
  return threshold !== null && threshold > 1
}

function ClampedAchievementText({
  as,
  className,
  text,
}: {
  as: "h3" | "p"
  className: string
  text: string | null
}) {
  const elementRef = useRef<HTMLHeadingElement & HTMLParagraphElement>(null)
  const [isTruncated, setIsTruncated] = useState(false)
  const Element = as

  useEffect(() => {
    const element = elementRef.current
    if (!element) return

    const updateTruncation = () => {
      setIsTruncated(
        element.scrollHeight > element.clientHeight + 1
        || element.scrollWidth > element.clientWidth + 1,
      )
    }

    updateTruncation()
    void document.fonts?.ready.then(updateTruncation)
    const resizeObserver = new ResizeObserver(updateTruncation)
    resizeObserver.observe(element)
    return () => resizeObserver.disconnect()
  }, [text])

  return (
    <Element className={className} ref={elementRef} title={isTruncated ? text ?? undefined : undefined}>
      {text}
    </Element>
  )
}

function getCardSlides(item: AchievementShowcaseItem, canBrowse: boolean): AchievementCardSlide[] {
  if (canBrowse) {
    return item.awardedLevels.map((level, index) => ({
      awardedAt: level.awardedAt,
      description: level.description,
      imageUrl: level.imageUrl,
      level: level.level,
      name: level.name,
      showProgress: index === item.awardedLevels.length - 1 && hasVisibleProgress(item.nextThreshold),
    }))
  }

  return [{
    awardedAt: item.awardedAt,
    description: item.description,
    imageUrl: item.imageUrl,
    level: item.highestAwardedLevel ?? item.nextLevel,
    name: item.name,
    showProgress: hasVisibleProgress(item.nextThreshold),
  }]
}

function AchievementCardPanel({
  compact,
  hideDescription,
  isAwarded,
  item,
  slide,
}: {
  compact: boolean
  hideDescription: boolean
  isAwarded: boolean
  item: AchievementShowcaseItem
  slide: AchievementCardSlide
}) {
  const level = formatLevel({ level: slide.level, levelCount: item.levelCount })
  const nextThreshold = item.nextThreshold
  const showProgress = item.progressAvailable !== false && slide.showProgress && hasVisibleProgress(nextThreshold)

  return (
    <div className={`flex h-full w-full shrink-0 basis-full flex-col items-center ${compact ? "absolute inset-0 px-2 py-3" : "px-2 pb-4 pt-4 sm:px-3"}`}>
      <div
        className={`grid w-full max-w-36 place-items-center ${compact ? "min-h-0 flex-1" : "aspect-square shrink-0"} ${
          isAwarded ? "text-amber-800" : "text-stone-400"
        }`}
      >
        <div className="relative size-full">
          {slide.imageUrl ? (
            <Image
              alt=""
              className="object-contain"
              fill
              sizes={`${ACHIEVEMENT_CARD_IMAGE_PX}px`}
              src={slide.imageUrl}
              unoptimized
            />
          ) : isAwarded ? (
            <span className="grid h-full w-full place-items-center">
              <Trophy className="size-12" />
            </span>
          ) : (
            <span className="grid h-full w-full place-items-center">
              <LockKeyhole className="size-12" />
            </span>
          )}
        </div>
      </div>
      <ClampedAchievementText
        as="h3"
        className={`${compact ? "mt-2 shrink-0" : "mt-3"} line-clamp-2 text-center text-sm font-bold leading-4 text-stone-950`}
        text={level ? `${slide.name} (${level})` : slide.name}
      />
      {!hideDescription ? <ClampedAchievementText
        as="p"
        className="mt-1 line-clamp-3 text-center text-xs leading-4"
        text={slide.description}
      /> : null}
      <div className={`mt-auto grid w-full shrink-0 gap-1 ${compact ? "pt-2" : "pt-3"}`}>
        {slide.awardedAt ? (
          <div className="flex items-center justify-center gap-1.5">
            <BadgeCheck className="size-4 shrink-0 text-teal-700" aria-hidden="true" />
            <p className="font-mono text-[10px] uppercase tracking-wider text-stone-600">
              {formatAchievementAwardedAt(slide.awardedAt)}
            </p>
          </div>
        ) : null}
        {showProgress ? (
          <div className="grid gap-0.5">
            <p className="text-center text-[10px] tabular-nums text-stone-600">
              {item.currentValue} / {nextThreshold}
            </p>
            <div
              className={`h-1.5 overflow-hidden rounded-full ${
                isAwarded ? "bg-amber-800/15" : "bg-stone-300/80"
              }`}
              role="progressbar"
              aria-label="Прогресс до следующего уровня"
              aria-valuemin={0}
              aria-valuemax={nextThreshold}
              aria-valuenow={Math.min(item.currentValue, nextThreshold)}
            >
              <div
                className={`h-full rounded-full ${
                  isAwarded ? "bg-amber-700" : "bg-stone-500"
                }`}
                style={{
                  width: `${Math.min(100, Math.max(0, (item.currentValue / nextThreshold) * 100))}%`,
                }}
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export function selectRecentAwardedAchievements(items: AchievementShowcaseItem[]) {
  return items
    .filter((item) => item.awardedAt !== null)
    .sort((left, right) => new Date(right.awardedAt!).getTime() - new Date(left.awardedAt!).getTime())
}

export function AchievementCard({
  compact = false,
  browseAwardedLevels = false,
  fillWidth = false,
  hideDescription = false,
  item,
}: {
  compact?: boolean
  browseAwardedLevels?: boolean
  fillWidth?: boolean
  hideDescription?: boolean
  item: AchievementShowcaseItem
}) {
  const canBrowse = browseAwardedLevels && item.awardedLevels.length > 1
  const slides = getCardSlides(item, canBrowse)
  const currentIndex = slides.length - 1
  const [selectedIndex, setViewIndex] = useState<number | null>(null)
  const viewIndex = Math.min(selectedIndex ?? currentIndex, currentIndex)
  const isAwarded = item.awardedAt !== null
  const pointerStart = useRef<{ x: number; y: number } | null>(null)

  function clearPointer(event: { currentTarget: HTMLElement; pointerId: number }) {
    pointerStart.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <article
      className={`group relative ${compact ? "aspect-[2/3]" : "h-full"} overflow-hidden rounded-md border ${
        isAwarded
          ? "border-amber-700/35 bg-amber-50/55"
          : "border-stone-300/80 bg-stone-100/45 text-stone-500"
      } ${fillWidth ? "w-full" : "shrink-0"} ${canBrowse ? "touch-pan-y" : ""}`}
      onPointerDown={canBrowse ? (event) => {
        if (event.pointerType === "mouse") return
        event.currentTarget.setPointerCapture(event.pointerId)
        pointerStart.current = { x: event.clientX, y: event.clientY }
      } : undefined}
      onPointerUp={canBrowse ? (event) => {
        const start = pointerStart.current
        clearPointer(event)
        if (!start) return
        const dx = event.clientX - start.x
        const dy = event.clientY - start.y
        if (Math.abs(dx) < SWIPE_THRESHOLD_PX || Math.abs(dx) <= Math.abs(dy)) return
        if (dx < 0) setViewIndex((index) => Math.min(currentIndex, (index ?? currentIndex) + 1))
        else setViewIndex((index) => Math.max(0, (index ?? currentIndex) - 1))
      } : undefined}
      onPointerCancel={canBrowse ? clearPointer : undefined}
    >
      <AchievementCardPanel
        compact={compact}
        hideDescription={hideDescription}
        key={`${item.code}-${slides[Math.min(viewIndex, currentIndex)]!.level ?? "locked"}`}
        isAwarded={isAwarded}
        item={item}
        slide={slides[Math.min(viewIndex, currentIndex)]!}
      />
      {canBrowse ? (
        <>
          {viewIndex > 0 ? (
            <CarouselArrowButton
              direction="previous"
              aria-label="Предыдущий уровень"
              className="absolute left-1 top-14 z-10 opacity-0 pointer-events-none group-hover:pointer-events-auto group-hover:opacity-100"
              onClick={() => setViewIndex((index) => Math.max(0, (index ?? currentIndex) - 1))}
            />
          ) : null}
          {viewIndex < currentIndex ? (
            <CarouselArrowButton
              direction="next"
              aria-label="Следующий уровень"
              className="absolute right-1 top-14 z-10 opacity-0 pointer-events-none group-hover:pointer-events-auto group-hover:opacity-100"
              onClick={() => setViewIndex((index) => Math.min(currentIndex, (index ?? currentIndex) + 1))}
            />
          ) : null}
        </>
      ) : null}
    </article>
  )
}
