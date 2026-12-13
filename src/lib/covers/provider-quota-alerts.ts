import "server-only";
import { getRedisClient } from "@/lib/services/redis";
import { persistProviderQuotaAlert } from "@/db/queries/provider-quota-alerts";
import type { SnapshotJobGuard } from "@/db/queries/provider-snapshots";
import { PROVIDER_QUOTA_ALERTS_PENDING_KEY, parseProviderQuotaAlert, providerQuotaAlertSubject } from "./provider-quota-alert-model";

type AlertRedis = Pick<NonNullable<Awaited<ReturnType<typeof getRedisClient>>>, "hScan" | "eval">;
const ACK = `if redis.call('HGET', KEYS[1], ARGV[1]) == ARGV[2] then return redis.call('HDEL', KEYS[1], ARGV[1]) end return 0`;

/** Pending observations have no TTL: an outage or UTC rollover must not erase the signal. */
export async function recoverProviderQuotaAlerts(options: {
  signal?: AbortSignal;
  guard?: SnapshotJobGuard;
  redis?: () => Promise<AlertRedis | null>;
  persist?: typeof persistProviderQuotaAlert;
} = {}) {
  const redis = await (options.redis ?? getRedisClient)();
  if (!redis) throw new Error("Provider quota alert Redis unavailable");
  let cursor = "0";
  let processed = 0;
  // Bound each run; recurring delivery drains remaining entries after successful acknowledgements.
  do {
    options.signal?.throwIfAborted();
    const batch = await redis.hScan(PROVIDER_QUOTA_ALERTS_PENDING_KEY, cursor, { COUNT: 100 });
    cursor = batch.cursor;
    for (const entry of batch.entries) {
      options.signal?.throwIfAborted();
      const alert = parseProviderQuotaAlert(entry.value);
      if (!alert || providerQuotaAlertSubject(alert) !== entry.field) throw new Error("Invalid pending provider quota alert");
      await (options.persist ?? persistProviderQuotaAlert)(alert, options.guard);
      await redis.eval(ACK, { keys: [PROVIDER_QUOTA_ALERTS_PENDING_KEY], arguments: [entry.field, entry.value] });
      processed++;
      if (processed >= 100) return;
    }
  } while (cursor !== "0");
}
