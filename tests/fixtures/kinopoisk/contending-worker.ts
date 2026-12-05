import "../server-runtime";

import { getDbClient } from "../../../src/db";
import { collectionImportHandler, executeImportSlice } from "../../../src/lib/collection-import/background-job";
import { downloadSlice } from "../../../src/lib/collection-import/kinopoisk/download-slice";
import { matchKinopoiskCollection } from "../../../src/lib/collection-import/kinopoisk/matching";
import { JobError } from "../../../src/lib/jobs/types";

async function main() {
  const input = JSON.parse(process.argv[2]) as Omit<Parameters<typeof collectionImportHandler.execute>[0], "signal">;
  const context = { ...input, signal: new AbortController().signal };
  if (process.argv[3] === "crash") {
    await executeImportSlice(context, {
      download: (profile, checkpoint, signal) => downloadSlice(profile, checkpoint, signal, () => async () => {
        process.send?.("started");
        return new Promise(() => {});
      }),
      match: matchKinopoiskCollection,
    });
    throw new Error("Crash fixture should be killed during the request");
  }
  try {
    await collectionImportHandler.execute(context);
    throw new Error("Second worker acquired the import lock");
  } catch (error) {
    if (!(error instanceof JobError) || error.code !== "import-waiting") throw error;
  } finally {
    await getDbClient().end();
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
