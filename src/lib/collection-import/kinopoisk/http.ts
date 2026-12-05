import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { setTimeout as delay } from "node:timers/promises";
import ipaddr from "ipaddr.js";
import { CookieJar } from "tough-cookie";

import { DEFAULT_KINOPOISK_REQUEST_TIMEOUT_SECONDS, isKinopoiskRequestTimeoutSeconds } from "../settings";
import type { CollectionImportError } from "../types";
import { KINOPOISK_ORIGIN, parseCanonicalVotesRedirect, parseUrl } from "./urls";

const MAX_BYTES = 4 * 1024 * 1024;
const REQUEST_INTERVAL_MS = 1_000;
const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
let nextRequestAt = 0;

export class KinopoiskRequestError extends Error {
  constructor(readonly code: CollectionImportError) {
    super(code);
  }
}

async function requestPage(url: URL, jar: CookieJar, onRequest?: () => void, signal?: AbortSignal, timeoutMs = DEFAULT_KINOPOISK_REQUEST_TIMEOUT_SECONDS * 1000) {
  signal?.throwIfAborted();
  const resolver = new Resolver({ timeout: 2_000, tries: 1 });
  const cancelDns = () => resolver.cancel();
  signal?.addEventListener("abort", cancelDns, { once: true });
  const addresses = await resolver.resolve4(url.hostname).finally(() => signal?.removeEventListener("abort", cancelDns));
  signal?.throwIfAborted();
  if (!addresses.length || addresses.some((address) => ipaddr.parse(address).range() !== "unicast")) {
    throw new KinopoiskRequestError("network_error");
  }

  const requestAt = Math.max(Date.now(), nextRequestAt);
  nextRequestAt = requestAt + REQUEST_INTERVAL_MS;
  await delay(Math.max(0, requestAt - Date.now()), undefined, { signal });

  return new Promise<{ html?: string; location?: string; status: number }>((resolve, reject) => {
    onRequest?.();
    const req = request(url, {
      method: "GET",
      agent: false,
      family: 4,
      // Use the checked address for TLS without performing another DNS lookup.
      lookup: (_hostname, _options, callback) => callback(null, addresses[0], 4),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html",
        "Accept-Language": "ru",
        "Accept-Encoding": "identity",
        Cookie: jar.getCookieStringSync(url.href),
      },
    }, async (response) => {
      try {
        for (const cookie of response.headers["set-cookie"] ?? []) {
          jar.setCookieSync(cookie, url.href, { ignoreError: true });
        }
        const status = response.statusCode ?? 0;
        if (![200, 403, 429].includes(status)) {
          response.destroy();
          resolve({ status, location: response.headers.location });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > MAX_BYTES) throw new KinopoiskRequestError("response_limit");
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(response.headers["content-type"] ?? "")?.[1]
          ?? /charset\s*=\s*["']?([\w-]+)/i.exec(bytes.subarray(0, 4096).toString("ascii"))?.[1]
          ?? "utf-8";
        resolve({ status, html: new TextDecoder(charset).decode(bytes) });
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    req.on("error", reject);
    req.end();
  });
}

export function createVotesPageLoader(onRequest?: () => void, signal?: AbortSignal, timeoutSeconds = DEFAULT_KINOPOISK_REQUEST_TIMEOUT_SECONDS) {
  if (!isKinopoiskRequestTimeoutSeconds(timeoutSeconds)) throw new Error("invalid-setting");
  const jar = new CookieJar();
  return async (userId: string, page: number) => {
    const url = new URL(`/user/${userId}/votes/list/vs/vote/perpage/200/page/${page}/`, KINOPOISK_ORIGIN);
    return classifyResponse(await requestWithAnonymousCookies(url, jar, timeoutSeconds, signal, onRequest), url);
  };
}

export async function resolveKinopoiskProfileAlias(alias: string, timeoutSeconds: number, signal?: AbortSignal) {
  const url = new URL(`/user/${encodeURIComponent(alias)}/votes/`, KINOPOISK_ORIGIN);
  const response = await requestWithAnonymousCookies(url, new CookieJar(), timeoutSeconds, signal);
  if (response.status === 404 || response.status === 410) return undefined;
  if (isRedirect(response.status) && response.location) {
    const profileId = parseCanonicalVotesRedirect(response.location, url);
    if (profileId) return profileId;
  }
  classifyResponse(response, url);
  return undefined;
}

function isRedirect(status: number) {
  return [301, 302, 303, 307, 308].includes(status);
}

async function requestWithAnonymousCookies(url: URL, jar: CookieJar, timeoutSeconds: number, signal?: AbortSignal, onRequest?: () => void) {
  const load = () => requestPage(url, jar, onRequest, signal, timeoutSeconds * 1000);
  const first = await load();
  const destination = first.location && isRedirect(first.status) ? parseUrl(first.location, url) : undefined;
  // Retry the original GET once with site cookies, without contacting SSO.
  if (destination?.origin === "https://sso.passport.yandex.ru" && destination.pathname === "/push"
    && jar.getCookieStringSync(url.href)) return load();
  return first;
}

function classifyResponse(response: Awaited<ReturnType<typeof requestPage>>, url: URL) {
  const destination = response.location ? parseUrl(response.location, url) : null;
  if (destination && isRedirect(response.status)) {
    if (/^\/(?:showcaptcha|checkcaptcha)(?:\/|$)/.test(destination.pathname)
      && ["www.kinopoisk.ru", "kinopoisk.ru", "yandex.ru", "www.yandex.ru"].includes(destination.hostname)) {
      throw new KinopoiskRequestError("captcha");
    }
    if (["sso.passport.yandex.ru", "passport.yandex.ru", "sso.kinopoisk.ru"].includes(destination.hostname)) {
      throw new KinopoiskRequestError("authorization_required");
    }
    throw new KinopoiskRequestError("unexpected_structure");
  }
  if (response.status === 401) throw new KinopoiskRequestError("authorization_required");
  if (response.status >= 500) throw new KinopoiskRequestError("network_error");
  if (response.html === undefined) throw new KinopoiskRequestError("unexpected_structure");
  return { html: response.html, status: response.status };
}
