import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { creatorRoles, entryCreatorSources, mediaItemMetadata, providerCreatorBindings } from "@/db/schema";
import { musicBrainzMemberContributions, type MusicBrainzMembershipPeriod } from "@/lib/creators/musicbrainz-members";
import type { MusicBrainzRow } from "@/lib/providers/musicbrainz-adapter";

export type MusicCreatorWork = { creatorId: number; primary: boolean; work: string[]; periods?: MusicBrainzMembershipPeriod[] };

/** Only confirmed MusicBrainz participation can supply performer identity or specialties. */
export async function getMusicCreatorWork(entryId: number): Promise<MusicCreatorWork[]> {
  const [metadata] = await db.select({ sourceProvider: mediaItemMetadata.sourceProvider, sourceExternalId: mediaItemMetadata.sourceExternalId, facts: mediaItemMetadata.facts })
    .from(mediaItemMetadata).where(eq(mediaItemMetadata.mediaItemId, entryId));
  if (metadata?.sourceProvider !== "musicbrainz") return [];
  const bindings = await db.select({ creatorId: entryCreatorSources.creatorId, externalId: providerCreatorBindings.externalCreatorId })
    .from(entryCreatorSources)
    .innerJoin(providerCreatorBindings, eq(providerCreatorBindings.id, entryCreatorSources.bindingId))
    .innerJoin(creatorRoles, eq(creatorRoles.id, entryCreatorSources.roleId))
    .where(and(eq(entryCreatorSources.entryId, entryId), eq(entryCreatorSources.provider, "musicbrainz"), eq(creatorRoles.code, "musician"), eq(providerCreatorBindings.provider, "musicbrainz"), eq(providerCreatorBindings.active, true)));
  const members = Array.isArray(metadata.facts.members) ? metadata.facts.members.filter((value): value is MusicBrainzRow => Boolean(value) && typeof value === "object" && !Array.isArray(value) && typeof value.id === "string") : [];
  const contributions = musicBrainzMemberContributions(members);
  const memberIds = new Set(contributions.map(row => row.externalId));
  const creators = new Map<string, MusicCreatorWork>();
  for (const binding of bindings) {
    const primary = binding.externalId === metadata.sourceExternalId;
    if (primary && metadata.facts.artistType !== "Person") continue;
    if (!primary && !memberIds.has(binding.externalId)) continue;
    const key = `${binding.creatorId}:${primary}`;
    const row = creators.get(key) ?? { creatorId: binding.creatorId, primary, work: [] };
    if (!primary) {
      const contribution = contributions.find(value => value.externalId === binding.externalId)!;
      row.work = [...new Set([...row.work, ...contribution.work])];
      row.periods = [...(row.periods ?? []), ...contribution.periods];
    }
    creators.set(key, row);
  }
  return [...creators.values()];
}
