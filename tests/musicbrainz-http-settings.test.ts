import assert from "node:assert/strict";
import test from "node:test";
import { getCoverProviderDefaultSettings } from "../src/lib/covers/provider-settings";
import { parseCoverProviderRateLimitsFormInput } from "../src/lib/forms/cover-settings";
import { resolveMusicBrainzHttpIntervalSeconds } from "../src/lib/providers/musicbrainz-http-settings";

function form(value?: string) {
  const data = new FormData();
  for (const { providerCode } of getCoverProviderDefaultSettings()) data.set(`providerSearchesPerDay:${providerCode}`, "1000");
  if (value !== undefined) data.set("musicbrainzHttpIntervalSeconds", value);
  return data;
}
test("MusicBrainz interval defaults to ten seconds and accepts bounded integer seconds", () => {
  for (const [value, expected] of [[undefined,10],["2",2],["30",30],["3600",3600]] as const) {
    const result = parseCoverProviderRateLimitsFormInput(form(value));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.value.find(row => row.providerCode === "musicbrainz")?.httpIntervalSeconds, expected);
  }
  for (const value of ["", "0", "1", "1.1", "2.5", "3601", "bad"]) assert.equal(parseCoverProviderRateLimitsFormInput(form(value)).ok, false);
  assert.equal(resolveMusicBrainzHttpIntervalSeconds(undefined), 10);
  assert.equal(resolveMusicBrainzHttpIntervalSeconds(30), 30);
  assert.equal(resolveMusicBrainzHttpIntervalSeconds(1), 10);
});
