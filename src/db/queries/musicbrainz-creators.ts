import { and, eq, inArray, sql } from "drizzle-orm";
import { creators, creatorTypes, creatorRoles, creatorRequests, creatorRequestMediaItems, entryCreators, entryCreatorSources, providerCreatorBindings, providerCreatorExclusions } from "@/db/schema";
import { normalizeSearchText } from "@/lib/search/normalize";
import { normalizeMusicBrainzCreatorProfile, type MusicBrainzCreatorReference } from "@/lib/creators/musicbrainz-members";
import { enqueueCreatorAutoApproval } from "./creator-auto-approval-jobs";
import { pruneEntryCreators, type CreatorTransaction } from "./creators";

/** Caller locks the entry; the normalized snapshot provides the complete creator roster. */
export async function syncMusicBrainzCreators(tx: CreatorTransaction, entryId: number, refs: MusicBrainzCreatorReference[], options: { enqueueApproval?: boolean } = {}) {
  const roleCodes = [...new Set(refs.map(ref => ref.roleCode))];
  const roles = new Map((roleCodes.length ? await tx.select().from(creatorRoles).where(inArray(creatorRoles.code, roleCodes)) : []).map(role => [role.code, role.id]));
  if (refs.some(ref => !roles.has(ref.roleCode) || !normalizeSearchText(ref.name) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(ref.externalId))) throw new Error("INVALID_MUSICBRAINZ_CREATORS");
  const groups = new Map<string, MusicBrainzCreatorReference[]>();
  for (const ref of refs) groups.set(ref.externalId, [...(groups.get(ref.externalId) ?? []), ref]);
  const requests: { request: typeof creatorRequests.$inferSelect; refs: MusicBrainzCreatorReference[]; detected: boolean }[] = [];
  for (const [externalId, group] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const [created] = await tx.insert(creatorRequests).values({ provider: "musicbrainz", mediaType: "music", externalCreatorId: externalId, externalCreatorName: group[0].name, normalizedExternalCreatorName: normalizeSearchText(group[0].name) }).onConflictDoNothing().returning();
    const [request] = await tx.select().from(creatorRequests).where(and(eq(creatorRequests.provider, "musicbrainz"), eq(creatorRequests.externalCreatorId, externalId))).for("update");
    requests.push({ request, refs: group, detected: Boolean(created) });
  }
  await tx.delete(entryCreatorSources).where(and(eq(entryCreatorSources.entryId, entryId), eq(entryCreatorSources.provider, "musicbrainz")));
  await tx.delete(creatorRequestMediaItems).where(and(eq(creatorRequestMediaItems.mediaItemId, entryId), sql`${creatorRequestMediaItems.requestId} in (select id from creator_requests where provider = 'musicbrainz' and external_creator_id is not null)`));
  for (const { request, refs: group } of requests) {
    const externalId = request.externalCreatorId!;
    await tx.insert(creatorRequestMediaItems).values(group.map(ref => ({ requestId: request.id, mediaItemId: entryId, roleId: roles.get(ref.roleCode)!, externalCreatorName: ref.name, sourcePosition: ref.position }))).onConflictDoNothing();
    await tx.update(creatorRequests).set({ externalCreatorName: group[0].name, normalizedExternalCreatorName: normalizeSearchText(group[0].name), lastSeenAt: new Date(), updatedAt: new Date() }).where(eq(creatorRequests.id, request.id));
    const [excluded] = await tx.select().from(providerCreatorExclusions).where(and(eq(providerCreatorExclusions.provider, "musicbrainz"), eq(providerCreatorExclusions.externalCreatorId, externalId)));
    const [binding] = await tx.select().from(providerCreatorBindings).where(and(eq(providerCreatorBindings.provider, "musicbrainz"), eq(providerCreatorBindings.externalCreatorId, externalId), eq(providerCreatorBindings.active, true)));
    const [boundCreator] = binding ? await tx.select({ typeCode: creatorTypes.code }).from(creators).innerJoin(creatorTypes, eq(creatorTypes.id, creators.typeId)).where(eq(creators.id, binding.creatorId)) : [];
    const compatible = group.every(ref => ref.profile && normalizeMusicBrainzCreatorProfile(ref.profile).typeCode === boundCreator?.typeCode);
    if (binding && compatible && !excluded && request.decision !== "exclude" && !(request.decision === null && request.manuallyReopened)) {
      if (request.decision === null) await tx.update(creatorRequests).set({ decision: "map", resolvedAt: new Date(), applyStatus: "processed", updatedAt: new Date() }).where(eq(creatorRequests.id, request.id));
      for (const ref of group) {
        const roleId = roles.get(ref.roleCode)!;
        await tx.insert(entryCreators).values({ entryId, creatorId: binding.creatorId, roleId }).onConflictDoNothing();
        await tx.insert(entryCreatorSources).values({ entryId, creatorId: binding.creatorId, roleId, provider: "musicbrainz", bindingId: binding.id, normalizedExternalCreatorName: `musicbrainz:${externalId}`, sourcePosition: ref.position }).onConflictDoNothing();
      }
    }
  }
  await pruneEntryCreators(tx, entryId);
  if (options.enqueueApproval !== false) await enqueueCreatorAutoApproval(tx, requests.filter(({ request }) => request.decision === null && !request.manuallyReopened && request.applyStatus === "pending").map(({ request }) => request.id));
}
