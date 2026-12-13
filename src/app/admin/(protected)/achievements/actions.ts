"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  createAchievementLevel,
  createAchievementWithFirstLevel,
  deleteAchievementIfUnawarded,
  deleteAchievementLevel,
  getAdminAchievementById,
  setAchievementEnabled,
  updateAchievementGeneral,
  updateAchievementLevel,
} from "@/db/queries/achievements";
import { logActivity } from "@/lib/activity-logs/server";
import {
  deleteAchievementImageBestEffort,
  uploadAchievementImage,
  uploadAchievementShowcaseBackgroundImage,
} from "@/lib/achievements/images";
import { isAchievementRarity } from "@/lib/achievements/model";
import { requireAdminUser } from "@/lib/auth/admin-auth";
import { getAchievementMechanic } from "@/lib/achievements/catalog";
import { db } from "@/db";
import { tags } from "@/db/schema";
import { eq } from "drizzle-orm";
import { generateEntityCode } from "@/lib/common/generated-code";
import { createJobRun } from "@/db/queries/jobs";
import { getAdminFranchiseOptions } from "@/db/queries/franchises";
import { getAdminMediaTypeAccessOptions } from "@/db/queries/media-types";
import {
  DEFAULT_JOB_MAX_ATTEMPTS,
  DEFAULT_JOB_RETRY_BASE_SECONDS,
  DEFAULT_JOB_RETRY_MAX_SECONDS,
  DEFAULT_JOB_TIMEOUT_SECONDS,
} from "@/lib/jobs/model";

async function enqueueAchievementBackfill(achievementId: number, adminUserId: number) {
  await createJobRun({
    createdByAdminId: adminUserId,
    maxAttempts: DEFAULT_JOB_MAX_ATTEMPTS,
    payload: { achievementIds: [achievementId] },
    retryBaseSeconds: DEFAULT_JOB_RETRY_BASE_SECONDS,
    retryMaxSeconds: DEFAULT_JOB_RETRY_MAX_SECONDS,
    source: "manual",
    timeoutSeconds: DEFAULT_JOB_TIMEOUT_SECONDS,
    type: "achievements.backfill",
  });
}

async function parseMechanicParams(formData: FormData, mechanicCode: string) {
  const mechanic = getAchievementMechanic(mechanicCode);
  if (!mechanic) throw new Error("invalid");
  const rawParams: Record<string, unknown> = {};
  for (const parameter of mechanic.params) {
    const raw = String(formData.get(parameter.code) ?? "").trim();
    if (!raw) continue;
    rawParams[parameter.code] = parameter.type !== "mediaType" ? Number(raw) : raw;
  }
  const roleIds = formData.getAll("creatorRoleIds").map(Number);
  if (roleIds.length) rawParams.creatorRoleIds = roleIds;
  if (formData.has("includeAdaptations")) rawParams.includeAdaptations = true;
  const params = mechanic.parseParams(rawParams) as Record<string, unknown>;
  const [mediaTypes, series] = await Promise.all([
    params.mediaType === undefined ? [] : getAdminMediaTypeAccessOptions(),
    params.seriesId === undefined ? [] : getAdminFranchiseOptions(),
  ]);
  if (params.mediaType !== undefined && !mediaTypes.some((item) => item.code === params.mediaType)) throw new Error("invalid");
  if (params.seriesId !== undefined && !series.some((item) => item.id === params.seriesId && item.publicationStatus === "published")) throw new Error("invalid");
  if (params.tagId !== undefined) {
    const [tag] = await db.select({ id: tags.id }).from(tags).where(eq(tags.id, Number(params.tagId)));
    if (!tag) throw new Error("invalid");
  }
  return { mechanic, params };
}

async function parseGeneralConfiguration(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const mechanicCode = String(formData.get("mechanic") ?? "");
  if (!name) throw new Error("invalid");
  const { mechanic, params } = await parseMechanicParams(formData, mechanicCode);
  return {
    description: description || null,
    enabled: formData.get("enabled") === "1",
    mechanic: mechanic.code,
    name,
    params,
    showWhenLocked: formData.get("showWhenLocked") === "1",
  };
}

function editPath(id: number, suffix = "") {
  return `/admin/achievements/${id}/edit${suffix}`;
}

function levelsPath(id: number, suffix = "") {
  return `/admin/achievements/${id}/edit?tab=levels${suffix}`;
}

function revalidateAchievementPaths() {
  revalidatePath("/author");
  revalidatePath("/users/[id]", "page");
  revalidatePath("/admin/achievements");
}

async function parseLevelPresentation(formData: FormData) {
  const name = String(formData.get("levelName") ?? "").trim();
  const description = String(formData.get("levelDescription") ?? "").trim();
  const rarity = formData.get("rarity");
  const threshold = Number(formData.get("threshold"));
  if (!Number.isSafeInteger(threshold) || threshold < 1 || !isAchievementRarity(rarity)) {
    throw new Error("invalid");
  }
  return {
    description: description || null,
    name: name || null,
    rarity,
    threshold,
  };
}

async function resolveLevelImageObjectKey(input: {
  achievementId: number;
  currentObjectKey: string | null;
  formData: FormData;
}) {
  const removeImage = input.formData.get("removeImage") === "1";
  const fileValue = input.formData.get("imageFile");
  const file = fileValue instanceof File && fileValue.size > 0 ? fileValue : null;
  if (file && !removeImage) {
    const uploaded = await uploadAchievementImage({ achievementId: input.achievementId, file });
    if (!uploaded.ok) return { error: uploaded.error as string, objectKey: null, uploadedObjectKey: null };
    return { error: null, objectKey: uploaded.objectKey, uploadedObjectKey: uploaded.objectKey };
  }
  return {
    error: null,
    objectKey: removeImage ? null : input.currentObjectKey,
    uploadedObjectKey: null,
  };
}

async function resolveLevelShowcaseBackgroundObjectKey(input: {
  achievementId: number;
  currentObjectKey: string | null;
  formData: FormData;
}) {
  const removeImage = input.formData.get("removeShowcaseBackgroundImage") === "1";
  const fileValue = input.formData.get("showcaseBackgroundImageFile");
  const file = fileValue instanceof File && fileValue.size > 0 ? fileValue : null;
  if (file && !removeImage) {
    const uploaded = await uploadAchievementShowcaseBackgroundImage({
      achievementId: input.achievementId,
      file,
    });
    if (!uploaded.ok) return { error: uploaded.error as string, objectKey: null, uploadedObjectKey: null };
    return { error: null, objectKey: uploaded.objectKey, uploadedObjectKey: uploaded.objectKey };
  }
  return {
    error: null,
    objectKey: removeImage ? null : input.currentObjectKey,
    uploadedObjectKey: null,
  };
}

async function deleteUploadedLevelImages(...objectKeys: Array<string | null>) {
  await Promise.all(objectKeys.map((objectKey) => deleteAchievementImageBestEffort(objectKey)));
}

export async function updateAchievementAction(formData: FormData) {
  const admin = await requireAdminUser();
  const id = Number(formData.get("achievementId"));
  if (!Number.isSafeInteger(id) || id <= 0) redirect("/admin/achievements?error=invalid");

  const achievement = await getAdminAchievementById(id);
  if (!achievement) redirect("/admin/achievements?error=missing");

  let configuration;
  try { configuration = await parseGeneralConfiguration(formData); } catch { redirect(editPath(id, "?error=invalid")); }

  let updated;
  try {
    updated = await updateAchievementGeneral({
      ...configuration,
      id,
    });
  } catch (error) {
    console.error("Не удалось сохранить ачивку.", error);
    redirect(editPath(id, "?error=save"));
  }

  if (!updated) {
    redirect("/admin/achievements?error=missing");
  }

  await logActivity({
    action: "achievement.updated",
    actorType: "admin",
    adminUserId: admin.id,
    entityType: "achievement",
    entityId: achievement.id,
    entityLabel: configuration.name,
    message: "Ачивка изменена.",
    metadata: {
      code: achievement.code,
      enabled: updated.enabled,
      showWhenLocked: updated.showWhenLocked,
    },
  });

  revalidateAchievementPaths();
  redirect(editPath(id, "?updated=1"));
}

export async function createAchievementAction(formData: FormData) {
  const admin = await requireAdminUser();
  let configuration;
  try { configuration = await parseGeneralConfiguration(formData); } catch { redirect("/admin/achievements/new?error=invalid"); }
  const firstLevelThreshold = Number(formData.get("firstLevelThreshold"));
  if (!Number.isSafeInteger(firstLevelThreshold) || firstLevelThreshold < 1) redirect("/admin/achievements/new?error=invalid");
  const code = generateEntityCode({ name: configuration.name, type: "achievement" })
  let achievement
  try {
    achievement = await createAchievementWithFirstLevel({
      ...configuration,
      code,
      firstLevelThreshold,
    })
  } catch (error) {
    console.error("Не удалось создать ачивку.", error)
    redirect("/admin/achievements/new?error=save")
  }
  if (achievement.enabled) await enqueueAchievementBackfill(achievement.id, admin.id)
  await logActivity({
    action: "achievement.updated",
    actorType: "admin",
    adminUserId: admin.id,
    entityType: "achievement",
    entityId: achievement.id,
    entityLabel: achievement.name,
    message: "Ачивка создана.",
    metadata: { code, mechanic: configuration.mechanic },
  })
  revalidateAchievementPaths()
  redirect(levelsPath(achievement.id, "&created=1"))
}

export async function createAchievementLevelAction(formData: FormData) {
  const admin = await requireAdminUser();
  const achievementId = Number(formData.get("achievementId"));
  if (!Number.isSafeInteger(achievementId) || achievementId <= 0) redirect("/admin/achievements?error=invalid");
  const achievement = await getAdminAchievementById(achievementId);
  if (!achievement) redirect("/admin/achievements?error=missing");

  let presentation;
  try { presentation = await parseLevelPresentation(formData); } catch { redirect(levelsPath(achievementId, "&error=invalid")); }

  const [imageResult, showcaseBackgroundResult] = await Promise.all([
    resolveLevelImageObjectKey({ achievementId, currentObjectKey: null, formData }),
    resolveLevelShowcaseBackgroundObjectKey({ achievementId, currentObjectKey: null, formData }),
  ]);
  if (imageResult.error || showcaseBackgroundResult.error) {
    await deleteUploadedLevelImages(
      imageResult.uploadedObjectKey,
      showcaseBackgroundResult.uploadedObjectKey,
    );
    redirect(levelsPath(achievementId, `&error=${imageResult.error ?? showcaseBackgroundResult.error}`));
  }

  let created
  try {
    created = await createAchievementLevel({
      achievementId,
      ...presentation,
      imageObjectKey: imageResult.objectKey,
      showcaseBackgroundImageObjectKey: showcaseBackgroundResult.objectKey,
    })
  } catch (error) {
    await deleteUploadedLevelImages(
      imageResult.uploadedObjectKey,
      showcaseBackgroundResult.uploadedObjectKey,
    )
    console.error("Не удалось добавить уровень ачивки.", error)
    redirect(levelsPath(achievementId, "&error=save"))
  }
  if (!created) {
    await deleteUploadedLevelImages(
      imageResult.uploadedObjectKey,
      showcaseBackgroundResult.uploadedObjectKey,
    )
    redirect("/admin/achievements?error=missing")
  }
  if (achievement.enabled) await enqueueAchievementBackfill(achievementId, admin.id)
  revalidateAchievementPaths()
  redirect(levelsPath(achievementId, "&updated=1"))
}

export async function updateAchievementLevelAction(formData: FormData) {
  const admin = await requireAdminUser();
  const achievementId = Number(formData.get("achievementId"));
  const levelId = Number(formData.get("levelId"));
  if (!Number.isSafeInteger(achievementId) || achievementId <= 0 || !Number.isSafeInteger(levelId) || levelId <= 0) {
    redirect("/admin/achievements?error=invalid");
  }
  const achievement = await getAdminAchievementById(achievementId);
  if (!achievement) redirect("/admin/achievements?error=missing");
  const currentLevel = achievement.levels.find((level) => level.id === levelId);
  if (!currentLevel) redirect(levelsPath(achievementId, "&error=invalid"));

  let presentation;
  try { presentation = await parseLevelPresentation(formData); } catch { redirect(levelsPath(achievementId, "&error=invalid")); }

  const [imageResult, showcaseBackgroundResult] = await Promise.all([
    resolveLevelImageObjectKey({
      achievementId,
      currentObjectKey: currentLevel.imageObjectKey,
      formData,
    }),
    resolveLevelShowcaseBackgroundObjectKey({
      achievementId,
      currentObjectKey: currentLevel.showcaseBackgroundImageObjectKey,
      formData,
    }),
  ]);
  if (imageResult.error || showcaseBackgroundResult.error) {
    await deleteUploadedLevelImages(
      imageResult.uploadedObjectKey,
      showcaseBackgroundResult.uploadedObjectKey,
    );
    redirect(levelsPath(achievementId, `&error=${imageResult.error ?? showcaseBackgroundResult.error}`));
  }

  let updated
  try {
    updated = await updateAchievementLevel({
      achievementId,
      levelId,
      ...presentation,
      imageObjectKey: imageResult.objectKey,
      showcaseBackgroundImageObjectKey: showcaseBackgroundResult.objectKey,
    })
  } catch (error) {
    await deleteUploadedLevelImages(
      imageResult.uploadedObjectKey,
      showcaseBackgroundResult.uploadedObjectKey,
    )
    console.error("Не удалось сохранить уровень ачивки.", error)
    const message = error instanceof Error && error.message === "achievement-level-locked" ? "level-locked" : "save"
    redirect(levelsPath(achievementId, `&error=${message}`))
  }
  if (!updated) {
    await deleteUploadedLevelImages(
      imageResult.uploadedObjectKey,
      showcaseBackgroundResult.uploadedObjectKey,
    )
    redirect(levelsPath(achievementId, "&error=invalid"))
  }
  if (currentLevel.imageObjectKey !== imageResult.objectKey) {
    await deleteAchievementImageBestEffort(currentLevel.imageObjectKey)
  }
  if (currentLevel.showcaseBackgroundImageObjectKey !== showcaseBackgroundResult.objectKey) {
    await deleteAchievementImageBestEffort(currentLevel.showcaseBackgroundImageObjectKey)
  }
  const thresholdChanged = currentLevel.threshold !== presentation.threshold
  if (achievement.enabled && thresholdChanged) await enqueueAchievementBackfill(achievementId, admin.id)
  revalidateAchievementPaths()
  redirect(levelsPath(achievementId, "&updated=1"))
}

export async function deleteAchievementLevelAction(formData: FormData) {
  await requireAdminUser();
  const achievementId = Number(formData.get("achievementId"));
  const levelId = Number(formData.get("levelId"));
  if (!Number.isSafeInteger(achievementId) || achievementId <= 0 || !Number.isSafeInteger(levelId) || levelId <= 0) {
    redirect("/admin/achievements?error=invalid");
  }
  const achievement = await getAdminAchievementById(achievementId);
  if (!achievement) redirect("/admin/achievements?error=missing");

  let deleted
  try {
    deleted = await deleteAchievementLevel({ achievementId, levelId })
  } catch (error) {
    console.error("Не удалось удалить уровень ачивки.", error)
    const message = error instanceof Error
      ? (error.message === "achievement-level-locked" ? "level-locked"
        : error.message === "achievement-level-last" ? "level-last" : "save")
      : "save"
    redirect(levelsPath(achievementId, `&error=${message}`))
  }
  if (!deleted) redirect(levelsPath(achievementId, "&error=invalid"))
  await Promise.all([
    deleteAchievementImageBestEffort(deleted.imageObjectKey),
    deleteAchievementImageBestEffort(deleted.showcaseBackgroundImageObjectKey),
  ])
  revalidateAchievementPaths()
  redirect(levelsPath(achievementId, "&updated=1"))
}

export async function toggleAchievementAction(formData: FormData) {
  const admin = await requireAdminUser()
  const id = Number(formData.get("achievementId"))
  const enabled = formData.get("enabled") === "1"
  if (!Number.isSafeInteger(id) || id <= 0) redirect("/admin/achievements?error=invalid")
  let updated
  try {
    updated = await setAchievementEnabled(id, enabled)
  } catch (error) {
    console.error("Не удалось переключить ачивку.", error)
    redirect("/admin/achievements?error=save")
  }
  if (!updated) redirect("/admin/achievements?error=missing")
  if (updated.enabled) await enqueueAchievementBackfill(updated.id, admin.id)
  await logActivity({
    action: "achievement.toggled",
    actorType: "admin",
    adminUserId: admin.id,
    entityType: "achievement",
    entityId: updated.id,
    entityLabel: updated.name,
    message: updated.enabled ? "Ачивка включена." : "Ачивка выключена.",
    metadata: { code: updated.code, enabled: updated.enabled },
  })
  revalidateAchievementPaths()
  redirect(updated.enabled ? "/admin/achievements?enabled=1" : "/admin/achievements?disabled=1")
}

export async function deleteAchievementAction(formData: FormData) {
  const admin = await requireAdminUser()
  const id = Number(formData.get("achievementId"))
  if (!Number.isSafeInteger(id) || id <= 0) redirect("/admin/achievements?error=invalid")
  let deleted
  try {
    deleted = await deleteAchievementIfUnawarded(id)
  } catch (error) {
    console.error("Не удалось удалить ачивку.", error)
    const message = error instanceof Error && error.message === "achievement-awarded" ? "awarded" : "save"
    redirect(`/admin/achievements?error=${message}`)
  }
  if (!deleted) redirect("/admin/achievements?error=missing")
  for (const objectKey of deleted.imageObjectKeys) {
    await deleteAchievementImageBestEffort(objectKey)
  }
  await logActivity({
    action: "achievement.deleted",
    actorType: "admin",
    adminUserId: admin.id,
    entityType: "achievement",
    entityId: deleted.id,
    entityLabel: deleted.name,
    message: "Ачивка удалена.",
    metadata: { code: deleted.code },
  })
  revalidateAchievementPaths()
  redirect("/admin/achievements?deleted=1")
}
