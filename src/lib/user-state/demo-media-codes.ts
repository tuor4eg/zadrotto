import { hasDemoRating, type DemoProfile } from "./demo-profile"

/** Canonical entries win conflicts; unrelated and recoverable local data is retained. */
export function remapDemoMediaCodes(profile: DemoProfile, aliases: ReadonlyMap<string, string>): DemoProfile {
  const ratings = { ...profile.ratings }
  const partRatings = { ...profile.partRatings }
  const statuses = { ...profile.statuses }
  for (const [oldCode, code] of aliases) {
    if (oldCode === code) continue
    if (ratings[oldCode]) {
      ratings[code] ??= ratings[oldCode]
      delete ratings[oldCode]
    }
    if (partRatings[oldCode]) {
      partRatings[code] = { ...partRatings[oldCode], ...partRatings[code] }
      delete partRatings[oldCode]
    }
    if (statuses[oldCode]) {
      statuses[code] ??= statuses[oldCode]
      delete statuses[oldCode]
    }
    if (hasDemoRating({ ...profile, ratings, partRatings }, code)) delete statuses[code]
  }
  return { ...profile, ratings, partRatings, statuses }
}
