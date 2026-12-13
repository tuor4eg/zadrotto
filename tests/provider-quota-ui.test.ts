import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProviderQuotaBadges } from "@/app/admin/(protected)/tools/providers/provider-quota-badges";
import type { ProviderDailyQuotaState } from "@/lib/covers/provider-quota-state";

function render(manual: ProviderDailyQuotaState["manual"], background: ProviderDailyQuotaState["background"]) {
  return renderToStaticMarkup(createElement(ProviderQuotaBadges, { quota: { providerCode: "tmdb", manual, background } }));
}

describe("provider daily quota badges", () => {
  it("identifies each exhausted pool explicitly", () => {
    const html = render({ limit: 10, used: 10, exhausted: true }, { limit: 20, used: 21, exhausted: true });
    assert.match(html, /Ручная квота исчерпана/);
    assert.match(html, /Фоновая квота исчерпана/);
    assert.equal((html.match(/text-red-700/g) ?? []).length, 2);
  });

  it("does not report manual exhaustion when only background is exhausted", () => {
    const html = render({ limit: 10, used: 9, exhausted: false }, { limit: 20, used: 20, exhausted: true });
    assert.doesNotMatch(html, /Ручная квота исчерпана/);
    assert.match(html, /Фоновая квота исчерпана/);
  });

  it("omits alerts for paused or unknown quotas and missing state", () => {
    assert.equal(render({ limit: 0, used: 100, exhausted: false }, { limit: 20, used: null, exhausted: false }), "");
    assert.equal(renderToStaticMarkup(createElement(ProviderQuotaBadges, {})), "");
  });
});
