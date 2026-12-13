import { and, eq, inArray, or } from "drizzle-orm"

import { db } from "@/db"
import { mediaItems } from "@/db/schema"
import { PUBLISHED_PUBLICATION_STATUS } from "@/lib/media/publication-status"
import { normalizeDemoHomeStatisticsCodes } from "@/lib/user-state/demo-home-statistics"

export async function getDemoHomeStatisticsMediaItems(mediaItemCodes: readonly unknown[]) {
  const uniqueCodes = normalizeDemoHomeStatisticsCodes(mediaItemCodes)

  if (uniqueCodes.length === 0) return []

  const rows = await db
    .select({
      code: mediaItems.code,
      legacyCode: mediaItems.legacyImportCode,
      mediaType: mediaItems.mediaType,
      releaseYear: mediaItems.releaseYear,
    })
    .from(mediaItems)
    .where(and(
      or(inArray(mediaItems.code, uniqueCodes), inArray(mediaItems.legacyImportCode, uniqueCodes)),
      eq(mediaItems.publicationStatus, PUBLISHED_PUBLICATION_STATUS),
    ))
  const byCode = new Map(rows.flatMap(row => [[row.code, row], ...(row.legacyCode ? [[row.legacyCode, row] as const] : [])] as const))
  return uniqueCodes.flatMap(code => {
    const row = byCode.get(code)
    return row ? [{ code, canonicalCode: row.code, mediaType: row.mediaType, releaseYear: row.releaseYear }] : []
  })
}
