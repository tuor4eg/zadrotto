import { createWriteStream } from "node:fs";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { JobError } from "@/lib/jobs/types";

const ENDPOINT = "https://query.wikidata.org/sparql";
const QUERY = `SELECT ?item ?kp ?tmdbMovie ?tmdbTv ?imdb WHERE {
  ?item wdt:P2603 ?kp.
  OPTIONAL { ?item wdt:P4947 ?tmdbMovie. }
  OPTIONAL { ?item wdt:P4983 ?tmdbTv. }
  OPTIONAL { ?item wdt:P345 ?imdb. }
}`;
const DOWNLOAD_TIMEOUT_MS = 90_000;
const MAX_BYTES = 64 * 1024 * 1024;

export async function downloadWikidataCsv(path: string, signal: AbortSignal) {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]);
  let bytes = 0;
  let lastByte: number | undefined;
  try {
    const response = await fetch(`${ENDPOINT}?${new URLSearchParams({ query: QUERY })}`, {
      headers: { Accept: "text/csv", "User-Agent": "Geekoteka/0.1 (https://github.com/tuor4eg/zadrotto)" },
      redirect: "error",
      signal: requestSignal,
    });
    if (!response.ok || !response.body || !/^text\/csv(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      throw new JobError("wikidata-response", `Wikidata не вернула CSV (HTTP ${response.status}).`);
    }

    const limit = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        lastByte = chunk.at(-1) ?? lastByte;
        if (bytes > MAX_BYTES) return callback(new JobError("wikidata-response-limit", "Выгрузка Wikidata превышает 64 МиБ."));
        callback(null, chunk);
      },
    });
    const body = response.body;
    const chunks = async function* () {
      const reader = body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          yield Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        }
      } finally {
        await reader.cancel();
      }
    };
    await pipeline(chunks(), limit, createWriteStream(path, { flags: "wx", mode: 0o600 }), { signal: requestSignal });
    if (lastByte !== 10) throw new JobError("wikidata-incomplete-csv", "CSV Wikidata не завершён переводом строки.");
    return bytes;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof JobError) throw error;
    if (requestSignal.aborted) throw new JobError("wikidata-download-timeout", "Истекло время загрузки Wikidata.");
    throw new JobError("wikidata-download", "Не удалось загрузить CSV Wikidata.", { cause: error });
  }
}
