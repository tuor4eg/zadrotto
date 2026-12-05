import { COLLECTION_LIMIT, publicEntry } from "../background-model";
import type { ImportedCollectionEntry } from "../types";
import { JobError } from "@/lib/jobs/types";
import { createVotesPageLoader, KinopoiskRequestError } from "./http";
import { parseVotesPage } from "./parse";

const MAX_PAGES = 100;
export type DownloadCheckpoint = { nextPage: number; total: number | null; downloaded: number };

export async function downloadSlice(
  profileId: string,
  initial: DownloadCheckpoint,
  signal: AbortSignal,
  createLoader = createVotesPageLoader,
  timeoutSeconds?: number,
) {
  let requests = 0;
  let warnings = 0;
  const load = createLoader(() => { requests++; }, signal, timeoutSeconds);
  const entries: ImportedCollectionEntry[] = [];
  const seen = new Set<string>();
  const checkpoint = { nextPage: initial.nextPage, total: initial.total, downloaded: initial.downloaded };
  const invalid = () => new JobError("incomplete_collection", "Некорректная последовательность страниц Кинопоиска.");
  const tooLarge = () => new JobError("collection-too-large", "Превышен лимит размера коллекции.", { retryable: false });

  for (let i = 0; i < 5; i++) {
    signal.throwIfAborted();
    if (checkpoint.nextPage > MAX_PAGES) throw invalid();
    const page = checkpoint.nextPage;
    const response = await load(profileId, page).catch((cause) => {
      signal.throwIfAborted();
      const code = cause instanceof KinopoiskRequestError ? cause.code : "network_error";
      throw new JobError(code, "Не удалось получить страницу Кинопоиска.", {
        retryable: !["private_profile", "captcha", "authorization_required", "response_limit"].includes(code),
      });
    });
    const parsed = parseVotesPage(response.html, profileId, page);
    if (!parsed.ok) {
      const code = response.status === 429 && parsed.error === "unexpected_structure" ? "network_error" : parsed.error;
      throw new JobError(code, "Не удалось прочитать список оценок Кинопоиска.", {
        retryable: !["private_profile", "captcha", "authorization_required"].includes(code),
      });
    }
    if (response.status !== 200) throw new JobError("network_error", "Кинопоиск отклонил запрос.");
    if (parsed.total > COLLECTION_LIMIT || checkpoint.downloaded + parsed.rows > COLLECTION_LIMIT) throw tooLarge();
    checkpoint.total ??= parsed.total;
    if (parsed.total !== checkpoint.total || (parsed.total > 0 && parsed.start !== checkpoint.downloaded + 1)
      || parsed.rows !== parsed.entries.length) throw invalid();
    for (const entry of parsed.entries) {
      if (seen.has(entry.externalId)) throw invalid();
      seen.add(entry.externalId);
      entries.push(publicEntry(entry));
    }
    warnings += parsed.errors.length;
    checkpoint.downloaded += parsed.rows;
    checkpoint.nextPage++;
    if (checkpoint.downloaded === checkpoint.total) break;
  }

  return { checkpoint, entries, warnings, requests, complete: checkpoint.total === checkpoint.downloaded };
}
