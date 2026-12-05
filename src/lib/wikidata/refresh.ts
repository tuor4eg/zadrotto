import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { dbClient } from "@/db";
import { JobError } from "@/lib/jobs/types";
import { downloadWikidataCsv } from "./source";

const LOCK = "wikidata.refresh-external-ids";
const MIN_KINOPOISK_IDS = 200_000;
const MIN_PREVIOUS_FRACTION = 0.8;

type RefreshContext = { runId: number; lockToken?: string; signal: AbortSignal };

export async function refreshWikidataExternalIds({ runId, lockToken, signal }: RefreshContext) {
  const startedAt = performance.now();
  const connection = await dbClient.reserve();
  try {
    const [lock] = await connection<{ acquired: boolean }[]>`
      select pg_try_advisory_lock(hashtextextended(${LOCK}, 0)) as acquired
    `;
    if (!lock.acquired) {
      throw new JobError("wikidata-refresh-busy", "Справочник Wikidata уже обновляется.", { deferSeconds: 120 });
    }

    try {
      signal.throwIfAborted();
      const directory = await mkdtemp(join(tmpdir(), "geekoteka-wikidata-"));
      try {
        const path = join(directory, "external-ids.csv");
        const bytes = await downloadWikidataCsv(path, signal);
        const counts = await replaceExternalIds(connection, path, { runId, lockToken, signal });
        return { ...counts, bytes, durationMs: Math.round(performance.now() - startedAt) };
      } finally {
        await rm(directory, { recursive: true, force: true }).catch(() => {
          console.warn("Wikidata refresh: could not remove temporary CSV", { runId });
        });
      }
    } finally {
      await connection`select pg_advisory_unlock(hashtextextended(${LOCK}, 0))`;
    }
  } finally {
    connection.release();
  }
}

async function replaceExternalIds(
  tx: Awaited<ReturnType<typeof dbClient.reserve>>,
  path: string,
  { runId, lockToken, signal }: RefreshContext,
) {
  // postgres.js exposes begin() on the pool, so use SQL on the reserved session.
  await tx`begin`;
  try {
    await tx`set local statement_timeout = '60s'`;
    await tx`set local lock_timeout = '5s'`;
    await tx`
      create temporary table wikidata_csv (
        item text, kp text, "tmdbMovie" text, "tmdbTv" text, imdb text
      ) on commit drop
    `;
    const writable = await tx`copy wikidata_csv from stdin with (format csv, header match)`.writable();
    await pipeline(createReadStream(path), writable, { signal });

    const [source] = await tx<{ rows: number; invalid_items: number }[]>`
      select count(*)::int as rows,
        count(*) filter (where item is null or item !~ '^https?://www[.]wikidata[.]org/entity/Q[1-9][0-9]*$')::int as invalid_items
      from wikidata_csv
    `;
    if (source.invalid_items) throw new JobError("wikidata-invalid-csv", "CSV Wikidata содержит некорректный QID.");

    await tx`
      create temporary table wikidata_candidates on commit drop as
      select substring(item from 'Q[0-9]+$') as wikidata_id, namespace, external_id,
        coalesce(external_id ~ pattern, false) as valid
      from wikidata_csv
      cross join lateral (values
        ('kinopoisk', kp, '^[0-9]+$'),
        ('tmdb:movie', "tmdbMovie", '^[0-9]+$'),
        ('tmdb:tv', "tmdbTv", '^[0-9]+$'),
        ('imdb', imdb, '^(tt|nm|ev|co|ch|ni)[0-9]+$')
      ) as ids(namespace, external_id, pattern)
      where namespace = 'kinopoisk' or nullif(external_id, '') is not null
    `;
    const [validation] = await tx<{ invalid: number }[]>`
      select count(*) filter (where not valid)::int as invalid from wikidata_candidates
    `;
    if (validation.invalid > source.rows * 0.001) {
      throw new JobError("wikidata-invalid-csv", `Слишком много некорректных идентификаторов в CSV Wikidata: ${validation.invalid}.`);
    }
    await tx`
      create temporary table wikidata_stage on commit drop as
      select distinct wikidata_id, namespace, external_id from wikidata_candidates where valid
    `;
    await tx`analyze wikidata_stage`;
    const stats = await tx<{ namespace: string; next_count: number; previous_count: number }[]>`
      with next as (select namespace, count(*)::int as n from wikidata_stage group by namespace),
           previous as (select namespace, count(*)::int as n from wikidata.external_ids group by namespace)
      select namespace, coalesce(next.n, 0) as next_count, coalesce(previous.n, 0) as previous_count
      from (values ('kinopoisk'), ('tmdb:movie'), ('tmdb:tv'), ('imdb')) as namespaces(namespace)
      left join next using (namespace)
      left join previous using (namespace)
    `;
    for (const { namespace, next_count, previous_count } of stats) {
      const minimum = namespace === "kinopoisk" ? MIN_KINOPOISK_IDS : 1;
      if (next_count < Math.max(minimum, Math.ceil(previous_count * MIN_PREVIOUS_FRACTION))) {
        throw new JobError("wikidata-insufficient-data", `Недостаточный объём Wikidata для ${namespace}: ${next_count} (было ${previous_count}).`);
      }
    }

    signal.throwIfAborted();
    if (!lockToken) throw new JobError("lease-lost", "Отсутствует право на выполнение задачи.", { retryable: false });
    const [lease] = await tx`
      select lock_expires_at > clock_timestamp() as current from public.job_runs
      where id = ${runId} and lock_token = ${lockToken} and status = 'running'
      for update
    `;
    if (!lease?.current) {
      throw new JobError("lease-lost", "Право на выполнение задачи истекло.", { retryable: false });
    }
    await tx`
      delete from wikidata.external_ids as target
      where not exists (
        select from wikidata_stage as stage
        where (stage.wikidata_id, stage.namespace, stage.external_id) =
              (target.wikidata_id, target.namespace, target.external_id)
      )
    `;
    await tx`
      insert into wikidata.external_ids (wikidata_id, namespace, external_id)
      select stage.wikidata_id, stage.namespace, stage.external_id from wikidata_stage as stage
      where not exists (
        select from wikidata.external_ids as target
        where (target.wikidata_id, target.namespace, target.external_id) =
              (stage.wikidata_id, stage.namespace, stage.external_id)
      )
    `;
    signal.throwIfAborted();
    await tx`commit`;
    return {
      counts: Object.fromEntries(stats.map(({ namespace, next_count }) => [namespace, next_count])),
      total: stats.reduce((sum, { next_count }) => sum + next_count, 0),
      sourceRows: source.rows,
      invalidIds: validation.invalid,
    };
  } catch (error) {
    await tx`rollback`;
    throw error;
  }
}
