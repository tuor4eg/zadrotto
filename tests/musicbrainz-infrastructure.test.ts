import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { validateCoverProviderCredentials } from "@/lib/covers/credential-validation";
import { getCoverProviderDefaultSettings } from "@/lib/covers/provider-settings";
import { runCoverProviderSmokeTest } from "@/lib/covers/provider-smoke-test";

describe("MusicBrainz infrastructure", () => {
  it("keeps the provider disabled in fallback settings", () => {
    assert.deepEqual(
      getCoverProviderDefaultSettings().find(({ providerCode }) => providerCode === "musicbrainz"),
      {
        providerCode: "musicbrainz",
        mediaType: "music",
        enabled: false,
        titleSearchMode: "off",
        coverSearchEnabled: true,
        priority: 10,
      },
    );
  });

  it("validates DSNs locally and rejects connection options outside the supported format", async () => {
    const validate = (dsn: string) => validateCoverProviderCredentials({
      providerCode: "musicbrainz",
      values: { dsn },
    });
    const dsn = "postgresql://reader:p%40ss@musicbrainz.invalid:5432/musicbrainz";

    assert.deepEqual(await validate(`${dsn}?sslmode=verify-full`), { ok: true });
    for (const invalid of [`${dsn}?options=-c%20role=other`, `${dsn}?statement_timeout=0`, "https://example.invalid"]) {
      assert.deepEqual(await validate(invalid), { ok: false, error: "invalid-credentials" });
    }
  });

  it("uses connection diagnostics without search credentials and redacts unexpected errors", async () => {
    const input = { providerCode: "musicbrainz", mediaType: "music", providerCredentials: {} } as const;
    const check = (checkConnection: () => Promise<"invalid-credentials" | null>) => runCoverProviderSmokeTest(input, {
      now: () => 0,
      providers: [{ code: "musicbrainz", mediaTypes: ["music"], checkConnection }],
    });

    assert.deepEqual(await check(async () => null), { ok: true, candidateTitle: null, latencyMs: 0 });
    assert.deepEqual(await check(async () => "invalid-credentials"), {
      ok: false, error: "invalid-credentials", httpStatus: null, latencyMs: 0, providerMessage: null,
    });
    assert.deepEqual(await check(async () => { throw new Error("postgresql://reader:secret@host/db"); }), {
      ok: false, error: "unavailable", httpStatus: null, latencyMs: 0, providerMessage: null,
    });
  });
});
