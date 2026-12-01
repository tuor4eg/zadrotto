import { confirmMusicBrainzPhotoIdentity, musicBrainzPhotoSearchNames, wikidataClaimValues, type MusicBrainzPhotoIdentity } from "./musicbrainz-photo-identity";
import type { CoverCandidate, CoverSearchInput, CoverSearchOptions } from "@/lib/covers/types";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const API_HOSTS = new Set(["www.wikidata.org", "commons.wikimedia.org"]);
type PhotoOptions = CoverSearchOptions & { photoOnly?: boolean };
type PhotoLinks = { id: string; links: { url: unknown }[] } | null;
type PhotoRuntime = {
  links(id: string): Promise<PhotoLinks>;
  identity?(id: string): Promise<MusicBrainzPhotoIdentity | null>;
  fetchJson(url: URL, timeoutMs: number): Promise<unknown>;
  getCache(key: string): Promise<string | null>;
  setCache(key: string, value: string, seconds: number): Promise<void>;
};
function object(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function plain(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/&(?:amp|quot|apos|lt|gt|nbsp);|&#(?:x[0-9a-f]+|\d+);/gi, (entity) => {
    const named: Record<string, string> = { "&amp;": "&", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " " };
    if (named[entity.toLowerCase()]) return named[entity.toLowerCase()];
    const numeric = entity.slice(2, -1); const code = numeric[0]?.toLowerCase() === "x" ? parseInt(numeric.slice(1), 16) : Number(numeric);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  }).replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 2000);
}
function safeUpload(value: unknown, thumbnail = false): value is string {
  if (typeof value !== "string") return false;
  try { const url = new URL(value); return url.protocol === "https:" && (url.hostname === "upload.wikimedia.org" || (thumbnail && url.hostname === "thumb.wikimedia.org")) && !url.username && !url.password && !url.port; } catch { return false; }
}
export function wikidataIdFromUrl(value: unknown) {
  if (typeof value !== "string") return null;
  try { const url = new URL(value); return url.protocol === "https:" && ["www.wikidata.org", "wikidata.org"].includes(url.hostname) && !url.username && !url.password && !url.port ? /^\/(?:wiki|entity)\/(Q[1-9]\d*)\/?$/.exec(url.pathname)?.[1] ?? null : null; } catch { return null; }
}
export function commonsPhotoCandidate(raw: unknown, title: string, id: string): CoverCandidate | null {
  const info = object(raw); const metadata = object(info.extmetadata);
  const field = (name: string) => plain(object(metadata[name]).value);
  const explicitAttribution = field("Attribution");
  const author = explicitAttribution || [field("Artist"), field("Credit")].filter(Boolean).join(" · "); let licenseUrl = field("LicenseUrl").replace(/^http:\/\//, "https://");
  let licenseName = "";
  const explicitPublicDomain = !licenseUrl && field("License") === "pd" && field("Copyrighted") === "False" && field("LicenseShortName") === "Public domain" && field("AttributionRequired") === "false";
  if (explicitPublicDomain) {
    licenseName = "Public domain";
    licenseUrl = "https://commons.wikimedia.org/wiki/Commons:Licensing#Public_domain";
  } else try {
    const license = new URL(licenseUrl);
    if (license.protocol !== "https:" || license.hostname !== "creativecommons.org" || license.username || license.password || license.port || license.search || license.hash) return null;
    const by = /^\/licenses\/(by|by-sa)\/(1\.0|2\.0|2\.5|3\.0|4\.0)\/?$/.exec(license.pathname);
    if (by) licenseName = `CC ${by[1].toUpperCase()} ${by[2]}`;
    else if (/^\/publicdomain\/(zero\/1\.0|mark\/1\.0)\/?$/.test(license.pathname)) licenseName = license.pathname.includes("zero") ? "CC0 1.0" : "Public domain";
    else return null;
  } catch { return null; }
  if (!author || !safeUpload(info.url) || !safeUpload(info.thumburl, true)) return null;
  const sourceUrl = typeof info.descriptionurl === "string" ? info.descriptionurl : "";
  try { const url = new URL(sourceUrl); if (url.protocol !== "https:" || url.hostname !== "commons.wikimedia.org" || !url.pathname.startsWith("/wiki/File:") || url.username || url.password || url.port) return null; } catch { return null; }
  if (typeof info.width !== "number" || typeof info.height !== "number" || info.width <= 0 || info.height <= 0) return null;
  return { id: `musicbrainz:${id}:photo`, provider: "musicbrainz", title, imageUrl: info.url, thumbnailUrl: info.thumburl, sourcePageUrl: sourceUrl, width: info.width, height: info.height, attribution: { author, licenseName, licenseUrl, sourceUrl, originalUrl: info.url, changes: "" } };
}
/** Only identity-linked File/Category pages are accepted; input URLs are never fetched. */
export function commonsTitleFromUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "commons.wikimedia.org" || url.username || url.password || url.port || url.hash) return null;
    const title = url.pathname.startsWith("/wiki/") ? decodeURIComponent(url.pathname.slice(6))
      : url.pathname === "/w/index.php" ? url.searchParams.get("title") : null;
    return title && /^(File|Category):[^|\\\r\n#]{1,250}$/.test(title) ? title.replaceAll("_", " ") : null;
  } catch { return null; }
}
function claimStrings(entity: Record<string, unknown>, property: string): string[] {
  const claims = object(entity.claims)[property];
  return Array.isArray(claims) ? claims.filter(claim => object(claim).rank !== "deprecated")
    .map(claim => object(object(object(claim).mainsnak).datavalue).value)
    .filter((value): value is string => typeof value === "string" && value.length > 0 && value.length <= 250 && !/[|\r\n]/.test(value)) : [];
}
async function resolveCreatorPortraits(artist: PhotoLinks, externalId: string, title: string, limit: number,
  fetchJson: PhotoRuntime["fetchJson"], getIdentity: PhotoRuntime["identity"], remaining: () => number): Promise<CoverCandidate[]> {
  const result: CoverCandidate[] = [];
  let failed = false;
  const request = async (host: "www.wikidata.org" | "commons.wikimedia.org", params: Record<string, string>) => {
    const url = new URL(`https://${host}/w/api.php`);
    url.search = new URLSearchParams({ ...params, format: "json" }).toString();
    const response = object(await fetchJson(url, remaining()));
    if (response.error) throw new Error("Portrait API error");
    return response;
  };
  const attempt = async (operation: () => Promise<void>) => {
    try { await operation(); } catch { failed = true; }
  };
  const seenFiles = new Set<string>();
  const files = async (titles: string[]) => {
    const unique = [...new Set(titles)].filter(name => !seenFiles.has(name));
    for (let offset = 0; offset < unique.length && result.length < limit; offset += 50) {
      const batch = unique.slice(offset, offset + 50);
      batch.forEach(name => seenFiles.add(name));
      const response = await request("commons.wikimedia.org", { action: "query", titles: batch.join("|"), redirects: "1", prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "500" });
      const pages = object(response.query).pages;
      if (!pages || typeof pages !== "object") throw new Error("Invalid Commons portrait response");
      for (const page of Object.values(object(pages)).sort((a, b) => String(object(a).title ?? "").localeCompare(String(object(b).title ?? ""), "en"))) {
        const info = object(page).imageinfo;
        if (!Array.isArray(info)) continue;
        const raw = object(info[0]);
        if (!safeUpload(raw.url) || !/\.(?:jpe?g|png|webp)$/i.test(new URL(raw.url).pathname)) continue;
        const candidate = commonsPhotoCandidate(raw, title, `${artist?.id ?? externalId}:commons:${object(page).pageid}`);
        if (candidate && !result.some(item => item.imageUrl === candidate.imageUrl)) {
          candidate.imageType = "photo";
          result.push(candidate);
          if (result.length >= limit) break;
        }
      }
    }
  };
  const seenEntities = new Set<string>();
  const entities: Record<string, unknown>[] = [];
  const loadEntity = async (id: string, verifyMbid = false) => {
    if (seenEntities.has(id)) return;
    seenEntities.add(id);
    const response = await request("www.wikidata.org", { action: "wbgetentities", ids: id, props: "claims" });
    const entity = object(object(response.entities)[id]);
    if (!Object.keys(entity).length) throw new Error("Invalid Wikidata portrait response");
    if (verifyMbid && !claimStrings(entity, "P434").some(value => [externalId, artist?.id].includes(value.toLowerCase()))) return;
    entities.push(entity);
    await files(claimStrings(entity, "P18").map(name => `File:${name}`));
  };
  const links = artist?.links ?? [];
  const ids = [...new Set(links.map(link => wikidataIdFromUrl(link.url)).filter((id): id is string => Boolean(id)))];
  for (const id of ids) {
    if (result.length >= limit) break;
    await attempt(() => loadEntity(id));
  }
  const commonsLinks = links.map(link => commonsTitleFromUrl(link.url)).filter((name): name is string => Boolean(name));
  if (result.length < limit) await attempt(() => files(commonsLinks.filter(name => name.startsWith("File:"))));
  const seenCategories = new Set<string>();
  let scannedFiles = 0;
  const categories = async () => {
    const names = [...commonsLinks.filter(name => name.startsWith("Category:")),
      ...entities.flatMap(entity => claimStrings(entity, "P373").map(name => `Category:${name.replace(/^Category:/, "")}`))];
    for (const name of [...new Set(names)]) {
      if (result.length >= limit || seenCategories.size >= 5 || scannedFiles >= 200) break;
      if (seenCategories.has(name)) continue;
      seenCategories.add(name);
      await attempt(async () => {
        let continuation: string | undefined;
        for (let page = 0; page < 4 && scannedFiles < 200 && result.length < limit; page++) {
          const response = await request("commons.wikimedia.org", { action: "query", list: "categorymembers", cmtitle: name,
            cmtype: "file", cmsort: "sortkey", cmdir: "asc", cmlimit: String(Math.min(50, 200 - scannedFiles)), ...(continuation ? { cmcontinue: continuation } : {}) });
          const members = object(response.query).categorymembers;
          if (!Array.isArray(members)) throw new Error("Invalid Commons category response");
          scannedFiles += members.length;
          await files(members.map(member => object(member).title).filter((value): value is string => typeof value === "string" && /^File:[^|\r\n]{1,250}$/.test(value)));
          const next = object(response.continue).cmcontinue;
          if (typeof next !== "string" || next === continuation) break;
          continuation = next;
        }
      });
    }
  };
  if (result.length < limit) await categories();
  if (result.length < limit) await attempt(async () => {
    const mbids = [...new Set([externalId.toLowerCase(), artist?.id].filter((value): value is string => Boolean(value)))];
    for (const mbid of mbids) {
      const response = await request("www.wikidata.org", { action: "query", list: "search", srsearch: `haswbstatement:P434=${mbid}`, srnamespace: "0", srlimit: "5" });
      const search = object(response.query).search;
      if (!Array.isArray(search)) throw new Error("Invalid Wikidata MBID search response");
      for (const match of search) {
        const id = object(match).title;
        if (typeof id === "string" && /^Q[1-9]\d*$/.test(id)) await attempt(() => loadEntity(id, true));
        if (result.length >= limit) break;
      }
      if (result.length >= limit) break;
    }
  });
  if (result.length < limit) await categories();
  if (!result.length && getIdentity) await attempt(async () => {
    const identity = await getIdentity(artist?.id ?? externalId);
    if (!identity) return;
    identity.discogsIds = links.flatMap(link => {
      if (typeof link.url !== "string") return [];
      try {
        const url = new URL(link.url);
        if (url.protocol !== "https:" || !["www.discogs.com", "discogs.com"].includes(url.hostname) || url.username || url.password || url.port) return [];
        const id = /^\/artist\/([1-9]\d*)(?:-[^/]*)?\/?$/.exec(url.pathname)?.[1];
        return id ? [id] : [];
      } catch { return []; }
    });
    const candidates = new Set<string>();
    for (const name of musicBrainzPhotoSearchNames(identity.names)) {
      if (candidates.size >= 10 || result.length >= limit) break;
      const response = await request("commons.wikimedia.org", { action: "query", list: "search", srnamespace: "14",
        srsearch: `"${name.replace(/["\\]/g, " ")}"`, srlimit: "5" });
      const matches = object(response.query).search;
      if (!Array.isArray(matches)) throw new Error("Invalid Commons name search response");
      for (const match of matches) {
        if (candidates.size >= 10) break;
        const category = object(match).title;
        if (typeof category !== "string" || !/^Category:[^|\r\n]{1,250}$/.test(category) || candidates.has(category)) continue;
        candidates.add(category);
        const pageResponse = await request("commons.wikimedia.org", { action: "query", titles: category, prop: "pageprops", ppprop: "wikibase_item", redirects: "1" });
        const pages = object(object(pageResponse.query).pages);
        // Confirm the actual category, rather than any unrelated page returned by the API.
        const page = Object.values(pages).map(object).find(page => page.ns === 14 && typeof page.title === "string");
        const qid = object(page?.pageprops).wikibase_item;
        if (typeof qid !== "string" || !/^Q[1-9]\d*$/.test(qid)) continue;
        const getEvidence = async (id: string) => {
          const response = await request("www.wikidata.org", { action: "wbgetentities", ids: id, props: "claims|labels|aliases" });
          const entity = object(object(response.entities)[id]);
          if (!Object.keys(entity).length) throw new Error("Invalid portrait identity response");
          return entity;
        };
        let evidenceId = qid;
        let entity = await getEvidence(qid);
        // Commons may link to a category item whose main topic (P301) is the person.
        if (!wikidataClaimValues(entity, "P31").some(value => object(value).id === "Q5")) {
          const topics = wikidataClaimValues(entity, "P301").map(value => object(value).id).filter((id): id is string => typeof id === "string" && /^Q[1-9]\d*$/.test(id));
          if (topics.length !== 1 || topics[0] === qid) continue;
          evidenceId = topics[0]; entity = await getEvidence(evidenceId);
        }
        const confirmation = confirmMusicBrainzPhotoIdentity(identity, entity);
        if (!confirmation) continue;
        const before = result.length;
        // Reuse exactly the bounded/licensed category reader; only confirmed categories enter it.
        commonsLinks.push(String(page?.title));
        await categories();
        for (const candidate of result.slice(before)) Object.assign(candidate, {
          identityEvidence: { method: confirmation, category: page?.title, wikidataId: evidenceId,
            musicbrainzId: identity.id, identity, wikidata: entity },
        });
        if (result.length >= limit || candidates.size >= 10) break;
      }
    }
  });
  if (!result.length && failed) throw new Error("Portrait sources unavailable");
  return result;
}
async function fetchJson(url: URL, timeoutMs: number): Promise<unknown> {
  if (!API_HOSTS.has(url.hostname) || url.protocol !== "https:") throw new Error("Invalid photo API host");
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json", "user-agent": "Geekoteka/1.0 (MusicBrainz artist photographs)" } });
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error("Photo API unavailable"); }
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let bytes = 0;
  try { while (true) { const next = await reader.read(); if (next.done) break; bytes += next.value.byteLength; if (bytes > MAX_RESPONSE_BYTES) throw new Error("Photo API response too large"); chunks.push(next.value); } } catch (error) { await reader.cancel(); throw error; }
  const result: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (object(result).error) throw new Error("Photo API error");
  return result;
}
const memory = new Map<string, { value: string; expires: number }>();
const inflight = new Map<string, Promise<CoverCandidate[]>>();
const runtime: PhotoRuntime = {
  async links(id) { const { getMusicBrainzArtistPhotoLinks } = await import("./musicbrainz-sql"); return getMusicBrainzArtistPhotoLinks(id); },
  async identity(id) { const { getMusicBrainzArtistPhotoIdentity } = await import("./musicbrainz-sql"); return getMusicBrainzArtistPhotoIdentity(id); },
  fetchJson,
  async getCache(key) { const local = memory.get(key); if (local && local.expires > Date.now()) return local.value; memory.delete(key); try { const { getRedisClient } = await import("@/lib/services/redis"); return await (await getRedisClient())?.get(key) ?? null; } catch { return null; } },
  async setCache(key, value, seconds) { if (memory.size >= 200) memory.delete(memory.keys().next().value!); memory.set(key, { value, expires: Date.now() + seconds * 1000 }); try { const { getRedisClient } = await import("@/lib/services/redis"); await (await getRedisClient())?.set(key, value, { EX: seconds }); } catch { /* Cache availability does not prevent photo retrieval. */ } },
};
async function resolveMusicBrainzArtistPhotos(input: CoverSearchInput, options: PhotoOptions, dependencies: PhotoRuntime = runtime): Promise<CoverCandidate[]> {
  const externalId = input.titleSource?.provider === "musicbrainz" ? input.titleSource.externalId : null;
  if (input.mediaType !== "music" || !externalId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(externalId)) return [];
  const key = `musicbrainz:artist-photos:${options.photoOnly ? "v7" : "v5"}:${externalId.toLowerCase()}:limit:${options.candidateLimit}${options.photoOnly ? ":portrait" : ""}`;
  const cached = options.bypassCache ? null : await dependencies.getCache(key);
  if (cached) { try { const value: unknown = JSON.parse(cached); if (Array.isArray(value) && value.length === 0) return []; if (Array.isArray(value) && value.every(item => object(item).provider === "musicbrainz" && safeUpload(object(item).imageUrl))) return (value as CoverCandidate[]).slice(0, options.candidateLimit); } catch { /* Retrieve invalid cached entries again. */ } }
  const artist = await dependencies.links(externalId);
  const ids = [...new Set(artist?.links.map(link => wikidataIdFromUrl(link.url)).filter((id): id is string => Boolean(id)))];
  const result: CoverCandidate[] = [];
  const timeout = Math.min(10_000, Math.max(1, options.requestTimeoutMs ?? 8000));
  const deadline = Date.now() + Math.min(14_000, options.requestTimeoutMs ?? 14_000);
  const remaining = () => { const time = deadline - Date.now(); if (time <= 0) throw new Error("Photo API timeout"); return Math.min(timeout, time); };
  if (options.photoOnly) {
    const portraits = await resolveCreatorPortraits(artist, externalId.toLowerCase(), input.title, options.candidateLimit, dependencies.fetchJson, dependencies.identity, remaining);
    await dependencies.setCache(key, JSON.stringify(portraits), portraits.length ? 86400 : 3600);
    return portraits;
  }
  const entities: Array<{ id: string; entity: Record<string, unknown> }> = [];
  for (const id of ids) {
    const wikidata = new URL("https://www.wikidata.org/w/api.php"); wikidata.search = new URLSearchParams({ action: "wbgetentities", ids: id, props: "claims", format: "json" }).toString();
    const entityResponse = object(await dependencies.fetchJson(wikidata, remaining()));
    if (entityResponse.error || !object(entityResponse.entities)[id]) throw new Error("Invalid Wikidata photo response");
    const entity = object(object(entityResponse.entities)[id]);
    entities.push({ id, entity });
  }
  for (const property of options.photoOnly ? ["P18"] : ["P154", "P18"]) {
  for (const { id, entity } of entities) {
    if (result.length >= options.candidateLimit) break;
    const claims = object(entity.claims)[property];
    const filenames = Array.isArray(claims) ? claims.filter(claim => object(claim).rank !== "deprecated").map(claim => object(object(object(claim).mainsnak).datavalue).value).filter((name): name is string => typeof name === "string" && name.length > 0 && name.length <= 250) : [];
    if (!filenames.length) continue;
    for (let offset = 0; offset < filenames.length && result.length < options.candidateLimit;) {
      const batch = filenames.slice(offset, offset + Math.min(50, options.candidateLimit - result.length));
      offset += batch.length;
      const commons = new URL("https://commons.wikimedia.org/w/api.php"); commons.search = new URLSearchParams({ action: "query", titles: batch.map(name => `File:${name}`).join("|"), prop: "imageinfo", iiprop: "url|size|extmetadata", iiurlwidth: "500", format: "json" }).toString();
      const commonsResponse = object(await dependencies.fetchJson(commons, remaining()));
      const pages = object(commonsResponse.query).pages;
      if (commonsResponse.error || !pages || typeof pages !== "object") throw new Error("Invalid Commons photo response");
      for (const page of Object.values(object(pages))) {
        const imageinfo = object(page).imageinfo; if (!Array.isArray(imageinfo)) continue;
        const candidate = commonsPhotoCandidate(imageinfo[0], input.title, `${artist?.id ?? externalId}:${id}:${object(page).pageid}`);
        if (candidate) candidate.imageType = property === "P154" ? "logo" : "photo";
        if (candidate && !result.some(photo => photo.imageUrl === candidate.imageUrl)) result.push(candidate);
      }
    }
  }
  }
  await dependencies.setCache(key, JSON.stringify(result), result.length ? 86400 : 3600);
  return result.slice(0, options.candidateLimit);
}

export async function getMusicBrainzArtistPhotos(input: CoverSearchInput, options: PhotoOptions, dependencies: PhotoRuntime = runtime): Promise<CoverCandidate[]> {
  if (dependencies !== runtime) return resolveMusicBrainzArtistPhotos(input, options, dependencies);
  const key = `${input.titleSource?.externalId}:${options.candidateLimit}:${options.bypassCache ?? false}:${options.photoOnly ?? false}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const request = resolveMusicBrainzArtistPhotos(input, options, dependencies);
  inflight.set(key, request);
  try { return await request; } finally { inflight.delete(key); }
}
