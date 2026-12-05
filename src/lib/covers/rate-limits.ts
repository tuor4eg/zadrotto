import {
  checkFixedWindowRateLimit,
  checkFixedWindowRateLimits,
  getFixedWindowRateLimitUsage,
} from "@/lib/rate-limits/redis";
import type { CoverProviderRateLimitValue } from "@/db/queries/cover-settings";
import { admitProviderRequest, getProviderRequestMode, ProviderRequestDeferredError } from "./provider-request-budget";
import type { CoverProviderCode } from "@/lib/covers/types";

export type CoverSearchRateLimitResult =
  | { ok: true }
  | {
      ok: false;
      status: 429 | 503;
      error: "author-rate-limit" | "rate-limit-unavailable";
      retryAfterSeconds?: number;
    };

export type AuthorCoverSearchLimits = {
  id: number;
  coverSearchesPerMinute: number | null;
  coverSearchesPerHour: number | null;
  coverSearchesPerDay: number | null;
};

export type ProviderCoverSearchRateLimitUsage = {
  providerCode: CoverProviderCode;
  used: number | null;
};

const PROVIDER_IMAGE_RELAY_REQUESTS_PER_MINUTE = 60;

export async function checkProviderImageRelayRateLimit(
  subject: string,
  checker = checkFixedWindowRateLimit,
) {
  const result = await checker({
    keyPrefix: "provider-image-relay",
    subject,
    window: "minute",
    limit: PROVIDER_IMAGE_RELAY_REQUESTS_PER_MINUTE,
  });

  // Preview images should remain available when Redis is temporarily unavailable.
  if (!result.ok) return { allowed: true, retryAfterSeconds: undefined };

  return {
    allowed: result.allowed,
    retryAfterSeconds: result.allowed ? undefined : result.retryAfterSeconds,
  };
}

export async function getProviderCoverSearchRateLimitUsage(
  rateLimits: readonly CoverProviderRateLimitValue[],
): Promise<ProviderCoverSearchRateLimitUsage[]> {
  return Promise.all(
    rateLimits.map(async (limit) => {
      const result = await getFixedWindowRateLimitUsage({
        keyPrefix: "cover-search:provider",
        subject: limit.providerCode,
        window: "day",
        limit: limit.searchesPerDay,
      });

      return {
        providerCode: limit.providerCode,
        used: result.ok ? result.used : null,
      };
    }),
  );
}

export async function checkAuthorCoverSearchRateLimit(
  author: AuthorCoverSearchLimits,
): Promise<CoverSearchRateLimitResult> {
  const result = await checkFixedWindowRateLimits(
    [
      {
        keyPrefix: "cover-search:author",
        subject: String(author.id),
        window: "minute",
        limit: author.coverSearchesPerMinute,
      },
      {
        keyPrefix: "cover-search:author",
        subject: String(author.id),
        window: "hour",
        limit: author.coverSearchesPerHour,
      },
      {
        keyPrefix: "cover-search:author",
        subject: String(author.id),
        window: "day",
        limit: author.coverSearchesPerDay,
      },
    ],
  );

  if (!result.ok) {
    return {
      ok: false,
      status: 503,
      error: "rate-limit-unavailable",
    };
  }

  if (!result.allowed) {
    return {
      ok: false,
      status: 429,
      error: "author-rate-limit",
      retryAfterSeconds: result.retryAfterSeconds,
    };
  }

  return { ok: true };
}

export function createProviderCoverSearchRateLimiter(
  rateLimits: readonly Pick<CoverProviderRateLimitValue, "providerCode" | "searchesPerDay">[],
) {
  const limitsByProviderCode = new Map(
    rateLimits.map((limit) => [limit.providerCode, limit.searchesPerDay]),
  );
  let blockedError: "provider-daily-limit" | "rate-limit-unavailable" | null = null;

  return {
    getBlockedError() {
      return blockedError;
    },
    hasUnavailableLimitCheck() {
      return blockedError === "rate-limit-unavailable";
    },
    async canSearchProvider(providerCode: CoverProviderCode) {
      if (getProviderRequestMode() === "background" || providerCode === "igdb" || providerCode === "rawg") return true;
      try {
        await admitProviderRequest(providerCode, {
          mode: "interactive", interactiveDailyLimit: limitsByProviderCode.get(providerCode) ?? null,
        });
        return true;
      } catch (error) {
        if (error instanceof ProviderRequestDeferredError) {
          // Let the transport report the cooldown with its Retry-After value.
          if (error.code === "provider-rate-limit") return true;
          if (error.code === "provider-daily-limit") {
            blockedError ??= error.code;
            return error.code;
          }
        }
        blockedError = "rate-limit-unavailable";
        return blockedError;
      }
    },
  }
}
