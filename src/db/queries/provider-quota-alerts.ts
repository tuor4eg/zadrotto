import { createHash } from "node:crypto";
import { db } from "@/db";
import { domainEvents, domainEventOutbox } from "@/db/schema";
import { withSnapshotJobGuard, type SnapshotJobGuard } from "./provider-snapshots";
import { enqueueDomainEventDispatch } from "@/lib/domain-events/queue";
import { providerQuotaAlertSubject, type ProviderDailyQuotaExhaustion } from "@/lib/covers/provider-quota-alert-model";

/** A stable UUID makes retries across processes idempotent using the existing event PK. */
export function providerQuotaAlertEventId(alert: ProviderDailyQuotaExhaustion) {
  const hex = createHash("sha256").update(`provider.daily-quota-exhausted:v1:${providerQuotaAlertSubject(alert)}`).digest("hex");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

export async function persistProviderQuotaAlert(alert: ProviderDailyQuotaExhaustion, guard?: SnapshotJobGuard) {
  const id = providerQuotaAlertEventId(alert);
  const write = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
    const [event] = await tx.insert(domainEvents).values({
      id, type: "provider.daily-quota-exhausted", aggregateType: "provider-quota",
      aggregateId: providerQuotaAlertSubject(alert), actorAuthorId: null,
      payload: alert,
    }).onConflictDoNothing().returning({ id: domainEvents.id });
    if (event) await tx.insert(domainEventOutbox).values({ eventId: event.id });
    return Boolean(event);
  };
  const created = guard ? await withSnapshotJobGuard(guard, write) : await db.transaction(write);
  if (created) await enqueueDomainEventDispatch(id, guard);
}
