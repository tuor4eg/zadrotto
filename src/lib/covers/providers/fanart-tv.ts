import { fetchCatalogRequest } from "@/lib/covers/provider-request-budget";
import { createHash } from "node:crypto";
import { ProviderHttpError, withProviderTimeout } from "@/lib/covers/providers/shared";
import type { CoverCandidate, CoverSearchInput, CoverSearchOptions, MediaProvider, TitleMetadataInput } from "@/lib/covers/types";

const MBID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const CATEGORIES = ["hdmusiclogo", "musiclogo", "artistthumb"] as const;
const MAX_BYTES = 2 * 1024 * 1024;
const CONNECTION_MBID = "f4a31f0a-51dd-4fa7-986d-3095c40c5ed9";
type JsonObject = Record<string, unknown>;
export type FanartRuntime = {
  fetch: typeof fetch;
  getCache(key: string): Promise<string | null>;
  setCache(key: string, value: string, seconds: number): Promise<void>;
};
const memory = new Map<string, { value: string; expires: number }>();
const runtime: FanartRuntime = {
  fetch: (url, init) => fetchCatalogRequest(new URL(String(url)), init ?? {}),
  async getCache(key) {
    const local = memory.get(key);
    if (local && local.expires > Date.now()) return local.value;
    memory.delete(key);
    try { const { getRedisClient } = await import("@/lib/services/redis"); return await (await getRedisClient())?.get(key) ?? null; } catch { return null; }
  },
  async setCache(key, value, seconds) {
    if (memory.size >= 100) memory.delete(memory.keys().next().value!);
    memory.set(key, { value, expires: Date.now() + seconds * 1000 });
    try { const { getRedisClient } = await import("@/lib/services/redis"); await (await getRedisClient())?.set(key, value, { EX: seconds }); } catch { /* Cache failures do not block retrieval. */ }
  },
};
const inflight = new WeakMap<FanartRuntime, Map<string, Promise<JsonObject | null>>>();
function object(value: unknown): value is JsonObject { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function text(value: unknown) { return typeof value === "string" ? value.replace(/<[^>]*>/g, "").trim().slice(0, 2000) : ""; }
function safeLink(value: unknown): string {
  if (typeof value !== "string") return "";
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.port ? url.href : ""; } catch { return ""; }
}
function asset(value: unknown): string | null {
  const url = safeLink(value);
  if (!url) return null;
  const parsed = new URL(url);
  return parsed.hostname === "assets.fanart.tv" && /^\/fanart\/.+\.(?:png|jpe?g|webp)$/i.test(parsed.pathname) && !parsed.search && !parsed.hash ? url : null;
}
function verified(value: unknown, mbid: string): value is JsonObject {
  return object(value) && typeof value.mbid_id === "string" && value.mbid_id.toLowerCase() === mbid && !value.error
    && CATEGORIES.every(category => value[category] === undefined || (Array.isArray(value[category]) && value[category].every(object)));
}
function retryAfter(value: string | null) {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) return Number(value);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : null;
}
async function request(mbid: string, apiKey: string, options: CoverSearchOptions, deps: FanartRuntime): Promise<JsonObject | null> {
  const url = new URL(`https://webservice.fanart.tv/v3.2/music/${mbid}`);
  url.searchParams.set("source", "musicbrainz");
  const response = await deps.fetch(url, { redirect: "error", headers: { accept: "application/json", "api-key": apiKey }, signal: withProviderTimeout(Math.min(10_000, Math.max(1, options.requestTimeoutMs ?? 8000))) });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 404) return null;
    const error = new ProviderHttpError(response.status, null, retryAfter(response.headers.get("retry-after")));
    if (response.status === 429) throw Object.assign(error, { code: "provider-rate-limit" });
    throw error;
  }
  if (!response.body) throw new Error("Fanart.tv returned an empty response");
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let bytes = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      bytes += part.value.byteLength; if (bytes > MAX_BYTES) throw new Error("Fanart.tv response too large");
      chunks.push(part.value);
    }
  } catch (error) { await reader.cancel(); throw error; }
  const result: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!verified(result, mbid)) throw new Error("Invalid Fanart.tv music response");
  return result;
}
export function fanartMusicCandidates(data: JsonObject | null, mbid: string, title: string): CoverCandidate[] {
  if (!data) return [];
  const result: CoverCandidate[] = []; const urls = new Set<string>();
  for (const category of CATEGORIES) {
    const images = Array.isArray(data[category]) ? data[category].filter(object) : [];
    images.sort((a, b) => (Number(b.likes) || 0) - (Number(a.likes) || 0) || String(a.id).localeCompare(String(b.id), "en", { numeric: true }));
    for (const image of images) {
      const original = asset(image.url);
      if (!original || !/^\d+$/.test(String(image.id)) || urls.has(original)) continue;
      urls.add(original);
      const sourceUrl = `https://fanart.tv/artist/${mbid}/`;
      result.push({ id: `music:${mbid}:${category}:${image.id}`, provider: "fanart-tv", imageType: category === "artistthumb" ? "photo" : "logo", title, imageUrl: original, thumbnailUrl: original.replace("/fanart/", "/preview/"), sourcePageUrl: sourceUrl,
        ...(Number.isFinite(Number(image.width)) && Number(image.width) > 0 ? { width: Number(image.width) } : {}),
        ...(Number.isFinite(Number(image.height)) && Number(image.height) > 0 ? { height: Number(image.height) } : {}),
        attribution: { author: "", licenseName: "", licenseUrl: "", sourceUrl, originalUrl: original, changes: "", copyright: text(image.copyright) || "Unknown", sourceLink: safeLink(image.copyright_link) || safeLink(image.source_link) },
      });
    }
  }
  return result;
}
async function load(mbid: string, options: CoverSearchOptions, deps: FanartRuntime) {
  const apiKey = options.providerCredentials?.["fanart-tv"]?.apiKey?.trim();
  if (!apiKey) throw new Error("Fanart.tv credentials are missing");
  const key = `fanart-tv:music:v1:${mbid}:${createHash("sha256").update(apiKey).digest("hex")}`;
  const resolve = async () => {
    if (!options.bypassCache) {
      const cached = await deps.getCache(key);
      if (cached && Buffer.byteLength(cached) <= MAX_BYTES) try { const parsed: unknown = JSON.parse(cached); if (parsed === null || verified(parsed, mbid)) return parsed; } catch { /* Refresh invalid cache entries. */ }
    }
    const data = await request(mbid, apiKey, options, deps);
    const populated = fanartMusicCandidates(data, mbid, "").length > 0;
    await deps.setCache(key, JSON.stringify(data), populated ? 86400 : 3600);
    return data;
  };
  let pending = inflight.get(deps); if (!pending) { pending = new Map(); inflight.set(deps, pending); }
  const flightKey = `${key}:${options.bypassCache === true}`;
  const existing = pending.get(flightKey); if (existing) return existing;
  const promise = resolve(); pending.set(flightKey, promise);
  try { return await promise; } finally { pending.delete(flightKey); }
}
export async function getFanartMusicCandidates(input: CoverSearchInput, options: CoverSearchOptions, deps = runtime): Promise<CoverCandidate[]> {
  if (input.mediaType !== "music" || input.titleSource?.provider !== "musicbrainz" || !MBID.test(input.titleSource.externalId)) return [];
  const mbid = input.titleSource.externalId.toLowerCase();
  return fanartMusicCandidates(await load(mbid, options, deps), mbid, input.title).slice(0, Math.max(0, options.candidateLimit));
}
export async function getFanartMusicCandidateById(id: string, options: CoverSearchOptions, deps = runtime): Promise<CoverCandidate | null> {
  const match = /^music:([^:]+):(hdmusiclogo|musiclogo|artistthumb):(\d+)$/.exec(id);
  if (!match || !MBID.test(match[1])) return null;
  const mbid = match[1].toLowerCase();
  return fanartMusicCandidates(await load(mbid, options, deps), mbid, "").find(candidate => candidate.id === `music:${mbid}:${match[2]}:${match[3]}`) ?? null;
}
export async function validateFanartCredentials(apiKey: string, deps = runtime) {
  if (!apiKey.trim()) return { ok: false as const, error: "empty-credentials" as const };
  try {
    await request(CONNECTION_MBID, apiKey.trim(), { candidateLimit: 1, tmdbResultScanLimit: 1, requestTimeoutMs: 8000 }, deps);
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof ProviderHttpError && [400, 401, 403].includes(error.status) ? "invalid-credentials" as const : "provider-unavailable" as const };
  }
}
export const fanartTvProvider = {
  code: "fanart-tv", mediaTypes: ["music"],
  supportsTitleSource(source: TitleMetadataInput) { return source.provider === "musicbrainz" && source.mediaType === "music" && MBID.test(source.externalId); },
  getCoverCandidatesByTitleSource: getFanartMusicCandidates,
  async checkConnection(credentials?: Record<string, string>) {
    if (!credentials?.apiKey) return "missing-credentials";
    const result = await validateFanartCredentials(credentials.apiKey);
    return result.ok ? null : result.error === "invalid-credentials" ? "invalid-credentials" : "unavailable";
  },
} satisfies MediaProvider;
