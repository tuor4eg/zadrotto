import { remapDemoMediaCodes } from "./demo-media-codes"
import {
  createEmptyDemoProfile,
  DEMO_ONBOARDING_STORAGE_AUTHOR_KEY,
  DEMO_PROFILE_STORAGE_EVENT,
  DEMO_PROFILE_STORAGE_KEY,
  DEMO_PROFILE_SCHEMA_VERSION,
  parseDemoProfile,
  type DemoProfile,
} from "@/lib/user-state/demo-profile"

import { DEMO_ACHIEVEMENT_TOAST_STORAGE_KEY } from "@/lib/user-state/demo-achievement-toasts"
import {
  ARCHIVE_ONBOARDING_STORAGE_EVENT,
  getArchiveOnboardingStorageKey,
} from "@/lib/onboarding/storage"

export const EMPTY_DEMO_PROFILE_SNAPSHOT = "null"

/** Persist known legacy profiles after subscription, never while reading a snapshot. */
export function migrateStoredDemoProfile() {
  if (typeof window === "undefined") return
  try {
    const stored = window.localStorage.getItem(DEMO_PROFILE_STORAGE_KEY)
    if (!stored) return
    const raw: unknown = JSON.parse(stored)
    if (!raw || typeof raw !== "object") return
    const version = (raw as Record<string, unknown>).schemaVersion
    if (version === DEMO_PROFILE_SCHEMA_VERSION || (version !== 1 && version !== 2)) return
    const profile = parseDemoProfile(raw)
    if (!profile) return
    window.localStorage.setItem(DEMO_PROFILE_STORAGE_KEY, JSON.stringify(profile))
    window.dispatchEvent(new Event(DEMO_PROFILE_STORAGE_EVENT))
  } catch {
    // Keep the readable in-memory profile even when storage is unavailable.
  }
}

export function readDemoProfile(): DemoProfile | null {
  if (typeof window === "undefined") return null

  try {
    const raw = window.localStorage.getItem(DEMO_PROFILE_STORAGE_KEY)
    if (!raw) return null
    return parseDemoProfile(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export function getDemoProfileSnapshot() {
  const profile = readDemoProfile()
  return profile ? JSON.stringify(profile) : EMPTY_DEMO_PROFILE_SNAPSHOT
}

export function subscribeDemoProfile(onStoreChange: () => void) {
  const onChange = () => {
    migrateStoredDemoProfile()
    onStoreChange()
  }
  window.addEventListener(DEMO_PROFILE_STORAGE_EVENT, onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener(DEMO_PROFILE_STORAGE_EVENT, onChange)
    window.removeEventListener("storage", onChange)
  }
}

export function writeDemoProfile(profile: DemoProfile) {
  if (typeof window === "undefined") return

  try {
    window.localStorage.setItem(DEMO_PROFILE_STORAGE_KEY, JSON.stringify(profile))
    window.dispatchEvent(new Event(DEMO_PROFILE_STORAGE_EVENT))
  } catch {
    // Private mode can block storage.
  }
}

export function clearDemoProfile() {
  if (typeof window === "undefined") return

  try {
    window.localStorage.removeItem(DEMO_PROFILE_STORAGE_KEY)
    window.localStorage.removeItem(DEMO_ACHIEVEMENT_TOAST_STORAGE_KEY)
    window.localStorage.removeItem(
      getArchiveOnboardingStorageKey(DEMO_ONBOARDING_STORAGE_AUTHOR_KEY),
    )
    window.dispatchEvent(new Event(DEMO_PROFILE_STORAGE_EVENT))
    window.dispatchEvent(new Event(ARCHIVE_ONBOARDING_STORAGE_EVENT))
  } catch {
    // Private mode can block storage.
  }
}

export function clearDemoProfileIfSnapshot(snapshot: string) {
  if (getDemoProfileSnapshot() !== snapshot) return false
  clearDemoProfile()
  return true
}

export function ensureDemoProfile(): DemoProfile {
  const existing = readDemoProfile()
  if (existing && existing.import.importedAt == null) return existing

  // A previous import may have happened before guest onboarding became part of
  // the demo cleanup. Start every genuinely new guest history from a clean slate.
  clearDemoProfile()
  const profile = createEmptyDemoProfile()
  writeDemoProfile(profile)
  return profile
}

export function hasActiveDemoProfile() {
  const profile = readDemoProfile()
  return Boolean(profile && profile.import.importedAt == null)
}

let codeMigration: Promise<void> | null = null

/** Resolve only known import keys, sharing one request across all demo subscribers. */
export async function migrateLegacyDemoMediaCodes() {
  if (codeMigration) return codeMigration
  const profile = readDemoProfile()
  if (!profile || profile.import.importedAt != null) return
  const codes = [...new Set([...Object.keys(profile.ratings), ...Object.keys(profile.partRatings), ...Object.keys(profile.statuses)])]
    .filter(code => /^import-[0-9a-f-]{36}-[1-9][0-9]*$/.test(code))
  if (!codes.length) return
  codeMigration = (async () => {
    try {
      const aliases = new Map<string, string>()
      for (let offset = 0; offset < codes.length; offset += 2000) {
        const batch = codes.slice(offset, offset + 2000)
        const response = await fetch("/api/demo-home-statistics", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mediaItemCodes: batch }),
        })
        if (!response.ok) return
        const body: unknown = await response.json()
        const items = body && typeof body === "object" ? (body as { items?: unknown }).items : null
        if (!Array.isArray(items)) return
        for (const item of items) {
          if (item && typeof item === "object" && batch.includes(item.code)
            && typeof item.canonicalCode === "string" && /^[a-z0-9-]{1,200}$/.test(item.canonicalCode)
            && item.code !== item.canonicalCode) aliases.set(item.code, item.canonicalCode)
        }
      }
      const latest = readDemoProfile()
      if (latest && latest.import.importedAt == null && aliases.size) writeDemoProfile(remapDemoMediaCodes(latest, aliases))
    } catch {
      // Preserve the original profile when offline or storage is unavailable.
    }
  })().finally(() => { codeMigration = null })
  return codeMigration
}
