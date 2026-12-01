import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";

const databaseUrl = process.env.MUSICBRAINZ_ARTIST_TEST_DATABASE_URL;

test("MusicBrainz automatic creators use linked RAW identity, profile dates and manual safeguards", { skip: !databaseUrl }, async () => {
  process.env.DATABASE_URL = databaseUrl!;
  const { db, getDbClient } = await import("../src/db");
  const { upsertMediaItemMetadata } = await import("../src/db/queries/media-item-metadata");
  const { resolveCreatorRequest } = await import("../src/db/queries/creator-requests");
  const { prepareAutomaticCreatorDecision } = await import("../src/db/queries/creator-auto-approval-decision");
  const { creatorRequests } = await import("../src/db/schema");
  const { eq } = await import("drizzle-orm");
  const { snapshotHash } = await import("../src/lib/providers/snapshot-values");
  const { describeMusicBrainzSource } = await import("../src/lib/providers/musicbrainz-adapter");
  const bandId = randomUUID(), personId = randomUUID(), unknownId = randomUUID();
  let itemId = 0;
  const createdIds: number[] = [];
  try {
    await db.transaction(async tx => {
      const [item] = await tx.execute<{ id: number }>(sql`insert into media_items(code,title,media_type) values(${`mb-auto-${bandId}`},'Auto test','music') returning id`);
      itemId = item.id;
      const raw = { id: bandId, name: `Band ${bandId}`, artist_type: "Group", begin_date: "2001", end_date: "2009", aliases: [{ id: randomUUID(), name: "Группа автотеста", locale: "ru" }], links: [], genres: [], members: [
        { id: personId, name: `Person ${personId}`, begin_date: "2003", end_date: "2004" },
        { id: unknownId, name: `Unknown ${unknownId}` },
      ], creatorProfiles: [
        { id: personId, name: `Person ${personId}`, artist_type: "Person", begin_date: "1981-02-03", end_date: "2020-04-05", aliases: [{ id: randomUUID(), name: "Музыкант автотеста", locale: "ru" }] },
        { id: unknownId, name: `Unknown ${unknownId}`, artist_type: "Other", aliases: [] },
      ] };
      const descriptor = describeMusicBrainzSource(bandId), hash = snapshotHash(raw);
      const [snapshot] = await tx.execute<{ id: number }>(sql`insert into provider_snapshots(provider_code,resource_type,external_id,api_method,request_params,request_key,payload,payload_hash,content_type,request_started_at,fetched_at)
        values('musicbrainz','artist',${bandId},${descriptor.apiMethod},${JSON.stringify(descriptor.requestParams)}::jsonb,${snapshotHash(descriptor.requestParams)},${JSON.stringify(raw)}::jsonb,${hash},'application/json',now(),now()) returning id`);
      await upsertMediaItemMetadata({ mediaItemId: itemId, sourceProvider: "musicbrainz", sourceExternalId: bandId, facts: {}, snapshotReferences: [{ id: snapshot.id, payloadHash: hash }] }, tx);
    });
    const requests = await db.select().from(creatorRequests).where(sql`${creatorRequests.externalCreatorId} in (${bandId},${personId},${unknownId})`);
    assert.equal(requests.length, 2);
    assert.equal(requests.some(row => row.externalCreatorId === bandId), false);
    for (const externalId of [personId]) {
      const request = requests.find(row => row.externalCreatorId === externalId)!;
      const resolutions = await Promise.allSettled([
        resolveCreatorRequest({ requestId: request.id, decision: "create", autoApprove: true }),
        resolveCreatorRequest({ requestId: request.id, decision: "create", autoApprove: true }),
      ]);
      assert.equal(resolutions.filter(result => result.status === "fulfilled").length, 1);
      const [count] = await db.execute<{ count: number }>(sql`select count(*)::int count from provider_creator_bindings where provider='musicbrainz' and external_creator_id=${externalId}`);
      assert.equal(count.count, 1);
      const [creator] = await db.execute<{ id: number; type: string; original_name: string; name_ru: string; name_ru_source: string; birth_date: string; death_date: string | null }>(sql`select c.*,t.code type from creators c join creator_types t on t.id=c.type_id join provider_creator_bindings b on b.creator_id=c.id where b.provider='musicbrainz' and b.external_creator_id=${externalId}`);
      createdIds.push(creator.id);
      assert.equal(creator.type, "person");
      assert.equal(creator.original_name, request.externalCreatorName);
      assert.equal(creator.name_ru_source, "provider");
      assert.equal(creator.birth_date, "1981-02-03");
      assert.equal(creator.death_date, "2020-04-05");
    }
    const personRequest = { ...requests.find(row => row.externalCreatorId === personId)!, decision: null, applyStatus: "pending" as const };
    const rollback = new Error("ROLLBACK_SAFEGUARD_FIXTURE");
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(sql`update creators set name_ru='Ручное имя',name_ru_source='manual',birth_date='1970' where id=${createdIds[0]}`);
      const decision = await prepareAutomaticCreatorDecision(tx, personRequest);
      assert.equal(decision.decision, "map");
      assert.equal(decision.creatorId, createdIds[0]);
      const [preserved] = await tx.execute(sql`select name_ru,name_ru_source,birth_date from creators where id=${createdIds[0]}`);
      assert.deepEqual({ ...preserved }, { name_ru: "Ручное имя", name_ru_source: "manual", birth_date: "1970" });
      throw rollback;
    }), error => error === rollback);
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(sql`insert into provider_creator_exclusions(provider,media_type,external_creator_id,external_creator_name,normalized_external_creator_name) values('musicbrainz','music',${personId},${personRequest.externalCreatorName},${personRequest.normalizedExternalCreatorName})`);
      await assert.rejects(prepareAutomaticCreatorDecision(tx, personRequest), /исключён/);
      throw rollback;
    }), error => error === rollback);
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(sql`update creators set type_id=(select id from creator_types where code='collective') where id=${createdIds[0]}`);
      await assert.rejects(prepareAutomaticCreatorDecision(tx, personRequest), /Тип подтверждённого/);
      throw rollback;
    }), error => error === rollback);
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(sql`delete from provider_creator_bindings where provider='musicbrainz' and external_creator_id=${personId}`);
      await assert.rejects(prepareAutomaticCreatorDecision(tx, personRequest), /Совпадение имени/);
      throw rollback;
    }), error => error === rollback);
    const unknown = requests.find(row => row.externalCreatorId === unknownId)!;
    await assert.rejects(db.transaction(tx => prepareAutomaticCreatorDecision(tx, unknown)), /ручная|ручной/);
    await db.update(creatorRequests).set({ manuallyReopened: true }).where(eq(creatorRequests.id, unknown.id));
    await assert.rejects(resolveCreatorRequest({ requestId: unknown.id, decision: "create", autoApprove: true }), /ручного/);
    const [remaining] = await db.select().from(creatorRequests).where(eq(creatorRequests.id, unknown.id));
    assert.equal(remaining.decision, null);
  } finally {
    if (itemId) await db.execute(sql`delete from media_items where id=${itemId}`);
    await db.execute(sql`delete from provider_creator_bindings where provider='musicbrainz' and external_creator_id in (${bandId},${personId},${unknownId})`);
    await db.execute(sql`delete from creator_requests where provider='musicbrainz' and external_creator_id in (${bandId},${personId},${unknownId})`);
    for (const id of createdIds) await db.execute(sql`delete from creators where id=${id}`);
    await db.execute(sql`delete from provider_snapshots where provider_code='musicbrainz' and external_id=${bandId}`);
    await getDbClient().end();
  }
});
