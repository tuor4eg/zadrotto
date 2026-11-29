import type { AuthorDigitalProfile } from "@/db/queries/author-digital-profile"
import type { DemoProfile } from "@/lib/user-state/demo-profile"
import { getDemoRatingsCount, getDemoRatedCodes, getDemoEffectiveScore } from "@/lib/user-state/demo-profile"
import {
  getAuthorResearchMessage,
  type AuthorResearchMessage,
} from "@/lib/main-page/author-research-message"
import { formatScore } from "@/lib/ratings/score"

export type HomeResearchSnapshot = {
  averageScore: number | null
  contributionCount: number
  digitalProfile: AuthorDigitalProfile
  ratingsCount: number
  reviewCount: number
  selectionSeed: number
}

export type HomeHeroStatisticIcon = "chart" | "pen" | "plus" | "quiz" | "star"

export type HomeHeroStatisticItem = {
  icon: HomeHeroStatisticIcon
  label: string
  value: string
}

export const EMPTY_HOME_DIGITAL_PROFILE: AuthorDigitalProfile = {
  activeSeries: null,
  bestKnownType: null,
  seriesRated: 0,
  seriesTotal: 0,
  strongestSeries: null,
  strongestSeriesCount: 0,
  unexploredType: null,
}

function hashSeed(value: string) {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0
  }
  return hash || 1
}

export function buildHomeResearchSnapshotFromAuthor(input: {
  authorId: number
  averageScore: number | null
  contributionCount: number
  digitalProfile: AuthorDigitalProfile
  ratingsCount: number
  reviewCount: number
}): HomeResearchSnapshot {
  return {
    averageScore: input.averageScore,
    contributionCount: input.contributionCount,
    digitalProfile: input.digitalProfile,
    ratingsCount: input.ratingsCount,
    reviewCount: input.reviewCount,
    selectionSeed: input.authorId,
  }
}

export function buildHomeResearchSnapshotFromDemo(profile: DemoProfile): HomeResearchSnapshot {
  const scores = getDemoRatedCodes(profile).map((code) => getDemoEffectiveScore(profile, code)!)
  const ratingsCount = getDemoRatingsCount(profile)
  const averageScore = ratingsCount === 0
    ? null
    : Math.round(scores.reduce((sum, score) => sum + score, 0) / ratingsCount)

  return {
    averageScore,
    contributionCount: 0,
    digitalProfile: EMPTY_HOME_DIGITAL_PROFILE,
    ratingsCount,
    reviewCount: 0,
    selectionSeed: hashSeed(profile.createdAt),
  }
}

export function getHomeResearchMessage(snapshot: HomeResearchSnapshot): AuthorResearchMessage {
  return getAuthorResearchMessage({
    averageScore: snapshot.averageScore,
    contributionCount: snapshot.contributionCount,
    digitalProfile: snapshot.digitalProfile,
    ratingsCount: snapshot.ratingsCount,
    reviewCount: snapshot.reviewCount,
    selectionSeed: snapshot.selectionSeed,
  })
}

export function buildHomeHeroStatisticItems(
  snapshot: HomeResearchSnapshot,
): HomeHeroStatisticItem[] {
  const statistics: Array<{ icon: HomeHeroStatisticIcon; label: string; rawValue: number | null }> = [
    { icon: "star", label: "Оценок", rawValue: snapshot.ratingsCount },
    { icon: "chart", label: "Средняя оценка", rawValue: snapshot.averageScore },
    { icon: "pen", label: "Рецензий", rawValue: snapshot.reviewCount },
    { icon: "plus", label: "Добавлено в архив", rawValue: snapshot.contributionCount },
  ]

  return statistics.flatMap((statistic) => {
    if (statistic.rawValue === null || statistic.rawValue <= 0) return []

    return [{
      icon: statistic.icon,
      label: statistic.label,
      value: statistic.label === "Средняя оценка"
        ? formatScore(statistic.rawValue)
        : statistic.rawValue.toLocaleString("ru-RU"),
    }]
  })
}
