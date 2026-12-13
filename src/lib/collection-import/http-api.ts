import "server-only";

import { getCurrentAuthor } from "@/lib/auth/author-auth";
import { getSiteOrigin } from "@/lib/site-url";
import { COLLECTION_PAGE_SIZE } from "./background-model";
import { startCollectionImport, reserveCollectionImport } from "@/db/queries/collection-imports";

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;

  if (process.env.NODE_ENV === "development") {
    const url = new URL(request.url);
    if (["http:", "https:"].includes(url.protocol)
      && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      && origin === url.origin) return true;
  }

  return origin === getSiteOrigin().origin;
}

export async function authorRequest(request: Request, execute: (authorId: number) => Promise<Response>) {
  const author = await getCurrentAuthor();
  if (!author) return json({ error: "authorization-required" }, 401);
  if (request.method !== "GET" && !sameOrigin(request)) return json({ error: "invalid-origin" }, 403);
  return execute(author.id);
}

export const validImportId = (id: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

export function pagination(request: Request) {
  const query = new URL(request.url).searchParams;
  const rawPage = query.get("page") ?? "1";
  if (!/^[1-9]\d{0,3}$/.test(rawPage)) return null;
  const page = Number(rawPage);
  return { page, offset: (page - 1) * COLLECTION_PAGE_SIZE, category: query.get("category") };
}

export async function jsonObject(request: Request, maxBytes = 2048): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json" || !request.body) return null;
  const reader = request.body.getReader();
  try {
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function startResponse(result: Awaited<ReturnType<typeof startCollectionImport>> | Awaited<ReturnType<typeof reserveCollectionImport>>) {
  if (result.kind === "ok") return json({ id: result.id }, 202);
  if (result.kind === "rate_limited") {
    return Response.json({ error: result.kind, retryAt: result.retryAt }, { status: 429, headers: {
      "Cache-Control": "private, no-store",
      "Retry-After": String(Math.max(1, Math.ceil((Date.parse(result.retryAt) - Date.now()) / 1000))),
    } });
  }
  return json({ error: result.kind }, result.kind === "not_found" ? 404 : ["disabled", "queue_full"].includes(result.kind) ? 503 : 409);
}
