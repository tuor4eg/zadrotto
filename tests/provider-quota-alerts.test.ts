import "./fixtures/server-runtime";
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProviderDailyQuotaStates, isProviderDailyQuotaExhausted } from "../src/lib/covers/provider-quota-state";
import { parseProviderQuotaAlert, providerQuotaAlertSubject } from "../src/lib/covers/provider-quota-alert-model";
import { recoverProviderQuotaAlerts } from "../src/lib/covers/provider-quota-alerts";
import { resolveNotificationDraft } from "../src/lib/notifications/draft";
import { getNotificationHref, getNotificationRecipientType, isAdminSubmissionNotificationType } from "../src/lib/notifications/catalog";
import { getExternalNotificationRoute, parseExternalNotificationRouteForm } from "../src/lib/notifications/routes";

const alert = { providerCode: "tmdb", mode: "interactive", limit: 3, used: 3, windowStart: Date.UTC(2026, 11, 6) } as const;
test("daily exhaustion is distinct from paused, unlimited, unknown and unused quotas", () => {
  assert.equal(isProviderDailyQuotaExhausted(3, 3), true);
  assert.equal(isProviderDailyQuotaExhausted(3, 4), true);
  for (const [limit, used] of [[3,2], [3,null], [0,5], [-1,5]] as const) assert.equal(isProviderDailyQuotaExhausted(limit, used), false);
  const [state] = buildProviderDailyQuotaStates([{ providerCode: "tmdb", searchesPerDay: 3, backgroundRequestsPerDay: 4, backgroundRequestsPerSecond: 1 }],
    [{ providerCode: "tmdb", used: 3 }], [{ providerCode: "tmdb", used: null }]);
  assert.equal(state.manual.exhausted, true);
  assert.equal(state.background.exhausted, false);
  assert.equal(state.background.used, null);
});
test("only valid daily observations are accepted; raised quotas and new UTC days have separate identities", () => {
  assert.deepEqual(parseProviderQuotaAlert(JSON.stringify(alert)), alert);
  for (const change of [{ mode: "second" }, { providerCode: "unknown" }, { windowStart: alert.windowStart + 1 }, { limit: 0 }, { used: 2 }]) {
    assert.equal(parseProviderQuotaAlert(JSON.stringify({ ...alert, ...change })), null);
  }
  assert.notEqual(providerQuotaAlertSubject(alert), providerQuotaAlertSubject({ ...alert, limit: 4 }));
  assert.notEqual(providerQuotaAlertSubject(alert), providerQuotaAlertSubject({ ...alert, windowStart: alert.windowStart + 86400000 }));
});
test("pending observations survive persistence failures and are acknowledged only after success", async () => {
  const entry = { field: providerQuotaAlertSubject(alert), value: JSON.stringify(alert) };
  let acknowledgements = 0;
  const redis = async () => ({ hScan: async () => ({ cursor: "0", entries: [entry] }), eval: async () => { acknowledgements++; return 1; } });
  await assert.rejects(recoverProviderQuotaAlerts({ redis, persist: async () => { throw new Error("database unavailable"); } }), /database unavailable/);
  assert.equal(acknowledgements, 0);
  await recoverProviderQuotaAlerts({ redis, persist: async row => { assert.deepEqual(row, alert); } });
  assert.equal(acknowledgements, 1);
});
test("quota notifications target admins and retain a separate configurable external route", async () => {
  const type = "provider.daily-quota-exhausted";
  assert.equal(getNotificationRecipientType(type), "admin");
  assert.equal(isAdminSubmissionNotificationType(type), false);
  assert.equal(getNotificationHref({ type, entityId: "tmdb", franchiseCode: null, mediaItemCode: null }), "/admin/tools/providers/limits");
  assert.equal(getExternalNotificationRoute(type)?.code, "provider_daily_quota_exhausted");
  const form = new FormData(); form.set("provider_daily_quota_exhausted_telegram", "1");
  assert.deepEqual(parseExternalNotificationRouteForm(form).provider_daily_quota_exhausted, ["telegram"]);
  const draft = await resolveNotificationDraft({} as never, { id: "fixture", type, actorAuthorId: null, aggregateType: "provider-quota", aggregateId: providerQuotaAlertSubject(alert), occurredAt: new Date(), schemaVersion: 1, payload: alert });
  assert.match(draft!.body, /TMDB.*ручные запросы.*3 из 3.*2026-12-06/);
  const background = await resolveNotificationDraft({} as never, { id: "fixture", type, actorAuthorId: null, aggregateType: "provider-quota", aggregateId: "fixture", occurredAt: new Date(), schemaVersion: 1, payload: { ...alert, mode: "background" } });
  assert.match(background!.body, /фоновые запросы/);
});
