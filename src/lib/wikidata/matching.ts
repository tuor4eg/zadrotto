import { sql } from "drizzle-orm";

import { db } from "@/db";
import { wikidataExternalIds } from "@/db/wikidata-schema";

export type ExternalIdentifier = { namespace: string; externalId: string };

export type ExternalIdCandidate = {
  wikidataId: string;
  identifiers: ExternalIdentifier[];
};

export type ExternalIdMatch = {
  source: ExternalIdentifier;
  status: "unique" | "ambiguous" | "missing";
  candidates: ExternalIdCandidate[];
};

type MatchRow = {
  source_namespace: string;
  source_id: string;
  wikidata_id: string;
  target_namespace: string | null;
  target_id: string | null;
};

function key({ namespace, externalId }: ExternalIdentifier) {
  return JSON.stringify([namespace, externalId]);
}

export function buildExternalIdMatchQuery(sources: readonly ExternalIdentifier[], targets?: readonly string[]) {
  const requested = JSON.stringify(sources.map(({ namespace, externalId }) => ({ namespace, external_id: externalId })));
  const targetCondition = targets === undefined
    ? sql`target.namespace <> source.namespace`
    : sql`target.namespace in (select jsonb_array_elements_text(${JSON.stringify(targets)}::jsonb))`;

  return sql`
    select source.namespace as source_namespace, source.external_id as source_id,
           source.wikidata_id, target.namespace as target_namespace, target.external_id as target_id
    from jsonb_to_recordset(${requested}::jsonb) as requested(namespace text, external_id text)
    join ${wikidataExternalIds} as source using (namespace, external_id)
    left join ${wikidataExternalIds} as target on target.wikidata_id = source.wikidata_id
      and ${targetCondition}
    order by source.namespace, source.external_id, source.wikidata_id, target.namespace, target.external_id
  `;
}

function matchStatus(candidates: ExternalIdCandidate[]): ExternalIdMatch["status"] {
  if (!candidates.some(({ identifiers }) => identifiers.length > 0)) return "missing";
  if (candidates.length > 1) return "ambiguous";

  const identifiers = candidates[0].identifiers;
  return new Set(identifiers.map(({ namespace }) => namespace)).size === identifiers.length
    ? "unique"
    : "ambiguous";
}

export async function matchExternalIds(
  sources: readonly ExternalIdentifier[],
  targetNamespaces?: readonly string[],
): Promise<ExternalIdMatch[]> {
  if (!sources.length) return [];

  const uniqueSources = [...new Map(sources.map((source) => [key(source), source])).values()];
  const rows = await db.execute<MatchRow>(buildExternalIdMatchQuery(uniqueSources, targetNamespaces));
  const matches = new Map<string, Map<string, ExternalIdCandidate>>();

  for (const row of rows) {
    const sourceKey = key({ namespace: row.source_namespace, externalId: row.source_id });
    let candidates = matches.get(sourceKey);
    if (!candidates) {
      candidates = new Map();
      matches.set(sourceKey, candidates);
    }
    let candidate = candidates.get(row.wikidata_id);
    if (!candidate) {
      candidate = { wikidataId: row.wikidata_id, identifiers: [] };
      candidates.set(row.wikidata_id, candidate);
    }
    if (row.target_namespace !== null && row.target_id !== null) {
      candidate.identifiers.push({ namespace: row.target_namespace, externalId: row.target_id });
    }
  }

  return sources.map((source) => {
    const candidates = [...(matches.get(key(source))?.values() ?? [])];
    return { source, status: matchStatus(candidates), candidates };
  });
}

export async function matchExternalId(source: ExternalIdentifier, targetNamespaces?: readonly string[]) {
  const [result] = await matchExternalIds([source], targetNamespaces);
  return result;
}
