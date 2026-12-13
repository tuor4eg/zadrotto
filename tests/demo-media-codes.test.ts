import assert from "node:assert/strict"
import { test } from "node:test"
import { createEmptyDemoProfile } from "../src/lib/user-state/demo-profile"
import { remapDemoMediaCodes } from "../src/lib/user-state/demo-media-codes"
import { migrateLegacyDemoMediaCodes, readDemoProfile, writeDemoProfile } from "../src/lib/user-state/demo-storage"

const oldCode = "import-f1b8d4d3-767c-477f-b400-57051dbb4f7f-1872"
const code = "film-bez-lica-12345678"
const updatedAt = "2026-12-01T00:00:00Z"

test("demo code migration merges scopes, prefers canonical values and keeps ratings exclusive with wanted", () => {
  const profile = createEmptyDemoProfile(updatedAt)
  profile.ratings[oldCode] = { score: 80, updatedAt }
  profile.ratings[code] = { score: 90, updatedAt }
  profile.partRatings[oldCode] = { "1": { score: 70, updatedAt }, "2": { score: 80, updatedAt } }
  profile.partRatings[code] = { "1": { score: 100, updatedAt } }
  profile.statuses[code] = { status: "wanted", updatedAt }
  profile.statuses.unrelated = { status: "wanted", updatedAt }
  const aliases = new Map([[oldCode, code]])
  const migrated = remapDemoMediaCodes(profile, aliases)
  assert.equal(migrated.ratings[oldCode], undefined)
  assert.equal(migrated.ratings[code].score, 90)
  assert.equal(migrated.partRatings[code]["1"].score, 100)
  assert.equal(migrated.partRatings[code]["2"].score, 80)
  assert.equal(migrated.statuses[code], undefined)
  assert.deepEqual(migrated.statuses.unrelated, profile.statuses.unrelated)
  assert.equal(profile.ratings[oldCode].score, 80)
  assert.deepEqual(remapDemoMediaCodes(migrated, aliases), migrated)
})

test("async demo code migration deduplicates requests, preserves concurrent edits and keeps data on failure", async () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
  const previousFetch = globalThis.fetch
  let stored: string | null = null
  const fakeWindow = Object.assign(new EventTarget(), { localStorage: {
    getItem: () => stored, setItem: (_key: string, value: string) => { stored = value },
  } })
  Object.defineProperty(globalThis, "window", { configurable: true, value: fakeWindow })
  try {
    const profile = createEmptyDemoProfile(updatedAt)
    profile.ratings[oldCode] = { score: 80, updatedAt }
    writeDemoProfile(profile)
    let requests = 0
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    globalThis.fetch = async () => {
      requests++
      await wait
      return Response.json({ items: [{ code: oldCode, canonicalCode: code }] })
    }
    const first = migrateLegacyDemoMediaCodes()
    const second = migrateLegacyDemoMediaCodes()
    const edited = readDemoProfile()!
    edited.ratings[oldCode].score = 90
    writeDemoProfile(edited)
    release()
    await Promise.all([first, second])
    assert.equal(requests, 1)
    assert.equal(readDemoProfile()?.ratings[code].score, 90)
    assert.equal(readDemoProfile()?.ratings[oldCode], undefined)
    writeDemoProfile(profile)
    globalThis.fetch = async () => { throw new Error("offline") }
    await migrateLegacyDemoMediaCodes()
    assert.equal(readDemoProfile()?.ratings[oldCode].score, 80)
    globalThis.fetch = async () => Response.json({ items: [{ code: oldCode, canonicalCode: code }] })
    fakeWindow.localStorage.setItem = () => { throw new Error("blocked") }
    await migrateLegacyDemoMediaCodes()
    assert.equal(readDemoProfile()?.ratings[oldCode].score, 80)
  } finally {
    globalThis.fetch = previousFetch
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow)
    else Reflect.deleteProperty(globalThis, "window")
  }
})
