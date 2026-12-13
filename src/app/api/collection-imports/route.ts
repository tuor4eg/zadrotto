import { getCollectionImportSettings, listCollectionImports, reserveCollectionImport, releaseCollectionImportReservation, startCollectionImport } from "@/db/queries/collection-imports";
import { authorRequest, json, jsonObject, pagination, startResponse } from "@/lib/collection-import/http-api";
import { parseKinopoiskProfile } from "@/lib/collection-import/kinopoisk";
import { KinopoiskRequestError, resolveKinopoiskProfileAlias } from "@/lib/collection-import/kinopoisk/http";
import { parseKinopoiskProfileAlias } from "@/lib/collection-import/kinopoisk/urls";

export function GET(request: Request) {
  return authorRequest(request, async (authorId) => {
    const page = pagination(request);
    if (!page) return json({ error: "invalid-page" }, 400);
    return json({ page: page.page, ...await listCollectionImports(authorId, page.offset) });
  });
}

export function POST(request: Request) {
  return authorRequest(request, async (authorId) => {
    const body = await jsonObject(request);
    if (typeof body?.url !== "string" || !/^https:\/\//i.test(body.url.trim())) {
      return json({ error: "invalid-url" }, 400);
    }
    let profileId = parseKinopoiskProfile(body.url);
    if (!profileId) {
      const alias = parseKinopoiskProfileAlias(body.url);
      if (!alias) return json({ error: "invalid-url" }, 400);
      const reservation = await reserveCollectionImport(authorId);
      if (reservation.kind !== "ok") return startResponse(reservation);
      try {
        const settings = await getCollectionImportSettings();
        profileId = await resolveKinopoiskProfileAlias(alias, settings.kinopoiskRequestTimeoutSeconds, request.signal);
        if (!profileId) return json({ error: "invalid-url" }, 400);
        return startResponse(await startCollectionImport(authorId, { profileId, reservationId: reservation.id }));
      } catch (error) {
        const code = error instanceof KinopoiskRequestError ? error.code : "network_error";
        return json({ error: code === "unexpected_structure" ? "network_error" : code }, 502);
      } finally {
        await releaseCollectionImportReservation(authorId, reservation.id);
      }
    }
    return startResponse(await startCollectionImport(authorId, { profileId }));
  });
}
