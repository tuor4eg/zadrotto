import { fetchCatalogRequest } from "@/lib/covers/provider-request-budget";
import {
  DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS,
  resolveProviderRequestTimeoutMs,
} from "@/lib/covers/config";
import type { CoverSearchInput, TitleSearchInput } from "@/lib/covers/types";

let strictHttpErrorsResolver: (() => boolean) | null = null;
export function bindProviderStrictHttpErrorsResolver(resolver: () => boolean) { strictHttpErrorsResolver = resolver; }
export function getActiveProviderStrictHttpErrors() { return strictHttpErrorsResolver?.() === true; }

let activeSignalResolver: (() => AbortSignal | undefined) | null = null;
export function bindProviderRequestSignalResolver(resolver: () => AbortSignal | undefined) { activeSignalResolver = resolver; }
export function getActiveProviderRequestSignal() { return activeSignalResolver?.(); }

let activeTimeoutResolver: (() => number) | null = null;

export function bindProviderRequestTimeoutResolver(resolver: () => number) {
  activeTimeoutResolver = resolver;
}

export function normalizeSearchQuery(input: CoverSearchInput | TitleSearchInput) {
  if ("query" in input) {
    return input.query.trim();
  }

  return (input.originalTitle || input.title).trim();
}

export function getFirstYear(value: string | null | undefined) {
  const match = value?.match(/^(\d{4})/);

  return match ? Number(match[1]) : undefined;
}

export function buildUrl(baseUrl: string, params: Record<string, string | number | boolean | null>) {
  const url = new URL(baseUrl);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  return url;
}

export function getActiveProviderRequestTimeoutMs() {
  return resolveProviderRequestTimeoutMs(
    activeTimeoutResolver?.() ?? DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS,
  );
}

export function withProviderTimeout(
  timeoutMs: number,
  signal?: AbortSignal | null,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(resolveProviderRequestTimeoutMs(timeoutMs));

  const signals = [timeoutSignal, signal, getActiveProviderRequestSignal()].filter((s): s is AbortSignal => Boolean(s));
  return signals.length === 1 ? timeoutSignal : AbortSignal.any(signals);
}

function buildProviderFetchInit(init?: RequestInit): RequestInit {
  const timeoutMs = getActiveProviderRequestTimeoutMs();
  const { signal: callerSignal, ...rest } = init ?? {};

  return {
    ...rest,
    signal: withProviderTimeout(timeoutMs, callerSignal),
    headers: {
      accept: "application/json",
      ...init?.headers,
    },
  };
}

export async function fetchJson<T>(url: URL, init?: RequestInit) {
  const response = await fetchCatalogRequest(url, buildProviderFetchInit(init));

  if (!response.ok) {
    if (getActiveProviderStrictHttpErrors() && ![404, 410].includes(response.status)) {
      await response.body?.cancel();
      throw new ProviderHttpError(response.status, null);
    }
    return null;
  }

  return (await response.json()) as T;
}

export class ProviderHttpError extends Error {
  constructor(
    readonly status: number,
    readonly providerMessage: string | null,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`Provider search failed with HTTP ${status}.`);
    this.name = "ProviderHttpError";
  }
}

function getProviderErrorMessage(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;

  const payload = value as {
    error?: unknown;
    errors?: unknown;
    message?: unknown;
  };
  const nestedError = payload.error && typeof payload.error === "object"
    ? (payload.error as { message?: unknown }).message
    : payload.error;
  const firstError = Array.isArray(payload.errors) ? payload.errors[0] : null;
  const candidates = [
    payload.message,
    nestedError,
    firstError && typeof firstError === "object"
      ? (firstError as { message?: unknown }).message
      : firstError,
  ];
  const message = candidates.find((candidate): candidate is string =>
    typeof candidate === "string" && Boolean(candidate.trim()));

  return message ? message.trim().replace(/\s+/g, " ").slice(0, 500) : null;
}

export async function fetchSearchJson<T>(url: URL, init?: RequestInit) {
  const response = await fetchCatalogRequest(url, buildProviderFetchInit(init));

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as unknown;
    throw new ProviderHttpError(response.status, getProviderErrorMessage(payload));
  }

  return (await response.json()) as T;
}
