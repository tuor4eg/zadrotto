"use server";

import { getRecentAwardedAchievements } from "@/db/queries/achievements";
import { getPublicAuthorStatistics } from "@/db/queries/friends";
import { getEffectiveMediaTypeOptions } from "@/db/queries/media-types";
import { requireAuthor } from "@/lib/auth/author-auth";
import { getSiteOrigin } from "@/lib/site-url";
import { mostStudiedDecade, topRatedTypes, type ProfileCardData } from "./data";

export async function loadProfileCard(): Promise<ProfileCardData> {
  const { id, name, avatarObjectKey } = await requireAuthor();
  const types = (await getEffectiveMediaTypeOptions(id)).filter(type => type.isEnabled);
  const [stats, achievements] = await Promise.all([
    getPublicAuthorStatistics(id, types.map(type => type.code)),
    getRecentAwardedAchievements(id),
  ]);
  return {
    name, avatarObjectKey,
    achievements: achievements.slice(0, 3).map(({ name, description, imageUrl }) => ({ name, description, imageUrl })),
    site: getSiteOrigin().host,
    media: topRatedTypes(types, stats.ratingSummary.distribution),
    averageScore: stats.ratingSummary.averageScore,
    decade: mostStudiedDecade(stats.ratingSummary.releaseYearDistribution),
  };
}
