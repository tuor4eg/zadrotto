import { JobError } from "@/lib/jobs/types";
import { validateMusicBrainzId } from "@/lib/providers/musicbrainz-adapter";
import type { JSONValue, SnapshotDescriptor } from "@/lib/providers/types";

export type MusicBrainzCaaSource = {
  provider: "musicbrainz";
  releaseMbid: string;
  coverId: string | null;
  mediaItemId: number;
} & ({ artistMbid: string; workMbid?: never } | { workMbid: string; artistMbid?: never });
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function buildMusicBrainzCaaSourceUrl(source: Pick<MusicBrainzCaaSource, "releaseMbid" | "coverId">): string;
export function buildMusicBrainzCaaSourceUrl(releaseMbid: string, coverId: string | null): string;
export function buildMusicBrainzCaaSourceUrl(source: Pick<MusicBrainzCaaSource, "releaseMbid" | "coverId"> | string, coverId?: string | null) {
  const release = validateMusicBrainzId(typeof source === "string" ? source : source.releaseMbid);
  const id = typeof source === "string" ? coverId ?? null : source.coverId;
  if (id !== null && !/^[1-9]\d*$/.test(id)) throw new Error("INVALID_CAA_COVER_ID");
  return `https://coverartarchive.org/release/${release}${id ? `?coverId=${id}` : ""}`;
}
export function parseMusicBrainzCaaSource(value: unknown): MusicBrainzCaaSource | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const s = value as Record<string, unknown>;
  const hasArtist = typeof s.artistMbid === "string" && MBID.test(s.artistMbid) && s.workMbid === undefined;
  const hasWork = typeof s.workMbid === "string" && MBID.test(s.workMbid) && s.artistMbid === undefined;
  if (s.provider !== "musicbrainz" || typeof s.releaseMbid !== "string" || !MBID.test(s.releaseMbid) || (!hasArtist && !hasWork)
    || (s.coverId !== null && (typeof s.coverId !== "string" || !/^[1-9]\d*$/.test(s.coverId))) || !Number.isSafeInteger(s.mediaItemId) || Number(s.mediaItemId) <= 0
    || Object.keys(s).some(key => !["provider", "releaseMbid", "artistMbid", "workMbid", "coverId", "mediaItemId"].includes(key))) return null;
  return s as MusicBrainzCaaSource;
}
export function describeMusicBrainzCaaSource(releaseMbid: string): SnapshotDescriptor {
  return { providerCode: "musicbrainz", resourceType: "release", externalId: validateMusicBrainzId(releaseMbid), apiMethod: "caa.release.images", requestParams: { version: 1 } };
}
/** Separate from the general relay: every manual redirect must stay on CAA/Archive image infrastructure. */
export function isSafeMusicBrainzCaaUrl(value: string, releaseMbid?: string) {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443") || u.hash) return false;
    if (u.hostname === "coverartarchive.org") {
      const match = /^\/release\/([0-9a-f-]{36})(?:\/[0-9]+(?:[.](?:jpg|jpeg|png|webp))?)?$/.exec(u.pathname);
      return Boolean(match && MBID.test(match[1]) && (!releaseMbid || match[1] === releaseMbid));
    }
    if (u.hostname === "archive.org" || /^(?:ia|dn)\d+\.(?:us|eu|ca)\.archive\.org$/.test(u.hostname)) {
      const match = /^\/(?:download|(?:[0-9]+\/)?items)\/mbid-([0-9a-f-]{36})\/[^/]+$/.exec(u.pathname);
      return Boolean(match && MBID.test(match[1]) && (!releaseMbid || match[1] === releaseMbid));
    }
    return false;
  } catch { return false; }
}
function normalizedImageUrl(value: string, releaseMbid?: string) {
  try {
    const u = new URL(value);
    // Historical CAA JSON may advertise HTTP. Upgrade only this exact origin, never redirect hops.
    if (u.protocol === "http:" && u.hostname === "coverartarchive.org" && !u.username && !u.password && !u.port) u.protocol = "https:";
    return isSafeMusicBrainzCaaUrl(u.href, releaseMbid) ? u.href : null;
  } catch { return null; }
}
function failure(code: string, retryable = false) { return new JobError(code, "Не удалось получить обложку Cover Art Archive.", { retryable }); }
async function bytes(response: Response, signal: AbortSignal) {
  const length = response.headers.get("content-length");
  if (length && Number(length) > MAX_BYTES) { await response.body?.cancel(); throw failure("caa-too-large"); }
  if (!response.body) throw failure("caa-empty-response");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > MAX_BYTES) throw failure("caa-too-large");
      chunks.push(item.value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return Buffer.concat(chunks);
}
async function request(url: string, accept: string, signal: AbortSignal, fetchImpl: typeof fetch, releaseMbid?: string) {
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    signal.throwIfAborted();
    if (!isSafeMusicBrainzCaaUrl(current, releaseMbid)) throw failure("caa-unsafe-url");
    const response = await fetchImpl(current, { redirect: "manual", signal, headers: { Accept: accept, "User-Agent": "Gikoteka/1.0 (https://gikoteka.top)" } });
    if ([301,302,303,307,308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location || hop === 5) throw failure("caa-redirect-limit");
      current = new URL(location, current).href;
      continue;
    }
    if (response.status === 404) { await response.body?.cancel(); return null; }
    if (!response.ok) {
      await response.body?.cancel();
      throw failure(`caa-http-${response.status}`, response.status === 429 || response.status >= 500);
    }
    return response;
  }
  throw failure("caa-redirect-limit");
}
async function timed<T>(signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>) {
  const combined = AbortSignal.any([AbortSignal.timeout(10_000), ...(signal ? [signal] : [])]);
  try { combined.throwIfAborted(); return await run(combined); }
  catch (error) {
    signal?.throwIfAborted();
    if (error instanceof JobError) throw error;
    throw failure(combined.aborted ? "caa-timeout" : "caa-network", true);
  }
}
export async function fetchMusicBrainzCaaMetadata(releaseMbid: string, options: { signal?: AbortSignal; fetch?: typeof fetch } = {}): Promise<JSONValue | null> {
  const url = buildMusicBrainzCaaSourceUrl(releaseMbid, null);
  return timed(options.signal, async signal => {
    const response = await request(url, "application/json", signal, options.fetch ?? fetch, releaseMbid);
    if (!response) return null;
    if (!/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")) { await response.body?.cancel(); throw failure("caa-json-type"); }
    const raw = (await bytes(response, signal)).toString("utf8");
    try {
      // Node 22 supplies the original numeric token; do not round CAA's bigint image IDs.
      return JSON.parse(raw, (key: string, value: unknown, context?: { source?: string }) =>
        key === "id" && typeof value === "number" && !Number.isSafeInteger(value) && context?.source && /^[1-9]\d*$/.test(context.source)
          ? context.source : value) as JSONValue;
    } catch { throw failure("caa-invalid-json"); }
  });
}
export function selectMusicBrainzCaaImage(payload: JSONValue, coverId: string | null, releaseMbid?: string): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || !Array.isArray(payload.images)) throw failure("caa-invalid-json");
  const images = payload.images.filter((row): row is { [key: string]: JSONValue } => Boolean(row && typeof row === "object" && !Array.isArray(row)));
  const selected = coverId ? images.find(row => (typeof row.id === "string" || (typeof row.id === "number" && Number.isSafeInteger(row.id))) && String(row.id) === coverId) : images.find(row => row.front === true);
  if (!selected) return null;
  const imageUrl = typeof selected.image === "string" ? normalizedImageUrl(selected.image, releaseMbid) : null;
  if (!imageUrl) throw failure("caa-unsafe-url");
  return imageUrl;
}
export async function fetchMusicBrainzCaaImage(imageUrl: string, options: { signal?: AbortSignal; fetch?: typeof fetch; releaseMbid?: string } = {}) {
  return timed(options.signal, async signal => {
    const response = await request(imageUrl, "image/jpeg,image/png,image/webp", signal, options.fetch ?? fetch, options.releaseMbid);
    if (!response) return null;
    const contentType = (response.headers.get("content-type") ?? "").split(";",1)[0].trim().toLowerCase();
    if (!TYPES.has(contentType)) { await response.body?.cancel(); throw failure("caa-image-type"); }
    return { body: await bytes(response, signal), contentType };
  });
}
