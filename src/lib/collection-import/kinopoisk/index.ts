import type { CollectionImportDiagnostics, CollectionImportError, CollectionImportProvider, CollectionImportResult, ImportedCollectionEntry } from "../types";
import { createVotesPageLoader, KinopoiskRequestError } from "./http";
import { parseVotesPage } from "./parse";
import { isKinopoiskUrl, parseUrl } from "./urls";

const MAX_PAGES = 100;
const PROFILE_ID = /^[1-9]\d{0,19}$/;

export function parseKinopoiskProfile(input: string) {
  const value = input.trim();
  if (PROFILE_ID.test(value)) return value;
  const url = parseUrl(value);
  if (!url || !isKinopoiskUrl(url)) return undefined;
  const id = /^\/user\/([1-9]\d{0,19})(?:\/votes(?:\/list\/vs\/vote\/perpage\/\d+\/page\/\d+)?)?\/?$/.exec(url.pathname)?.[1];
  return id;
}

export function createKinopoiskImportProvider(
  createLoader: typeof createVotesPageLoader = createVotesPageLoader,
): CollectionImportProvider {
  return {
    id: "kinopoisk",
    async fetchCollection(input): Promise<CollectionImportResult> {
      const diagnostics: CollectionImportDiagnostics = {
        pages: 0, rows: 0, uniqueIds: 0, validRatings: 0, unratedRows: 0, parseErrors: [],
      };
      const failure = (error: CollectionImportError) =>
        ({ ok: false, error, diagnostics }) as const;
      const userId = parseKinopoiskProfile(input);
      if (!userId) return failure("invalid_input");

      const loadPage = createLoader();
      const entries = new Map<string, ImportedCollectionEntry>();
      let previousEnd = 0;
      let total: number | undefined;
      let missingEntries = false;

      for (let page = 1; page <= MAX_PAGES; page++) {
        let response;
        try {
          response = await loadPage(userId, page);
        } catch (error) {
          return failure(error instanceof KinopoiskRequestError ? error.code : "network_error");
        }
        diagnostics.pages++;
        const parsed = parseVotesPage(response.html, userId, page);
        if (!parsed.ok) {
          if (["incomplete_collection", "unexpected_structure"].includes(parsed.error)) {
            diagnostics.parseErrors.push({ page, message: "Структура или диапазон списка не прошли проверку" });
          }
          return failure(response.status === 429 && parsed.error === "unexpected_structure" ? "network_error" : parsed.error);
        }
        if (response.status !== 200) return failure("network_error");
        diagnostics.rows += parsed.rows;
        diagnostics.validRatings += parsed.validRatings;
        diagnostics.unratedRows += parsed.unratedRows;
        diagnostics.parseErrors.push(...parsed.errors);

        total ??= parsed.total;
        if (parsed.total !== total || (total > 0 && parsed.start !== previousEnd + 1)) {
          diagnostics.parseErrors.push({ page, message: "Разрыв диапазонов или изменение размера коллекции" });
          return failure("incomplete_collection");
        }

        missingEntries ||= parsed.entries.length !== parsed.rows;
        for (const entry of parsed.entries) {
          if (entries.has(entry.externalId)) {
            diagnostics.parseErrors.push({ page, message: "Повтор идентификатора произведения" });
            missingEntries = true;
            continue;
          }
          entries.set(entry.externalId, entry);
        }
        diagnostics.uniqueIds = entries.size;
        previousEnd = parsed.end;

        if (previousEnd === total) {
          if (missingEntries) return failure("incomplete_collection");
          return { ok: true, source: { provider: "kinopoisk", collectionId: userId }, entries: [...entries.values()], diagnostics };
        }
      }
      return failure("incomplete_collection");
    },
  };
}

export const kinopoiskImportProvider = createKinopoiskImportProvider();
