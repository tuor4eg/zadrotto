import "server-only";

import postgres from "postgres";
import { getRuntimeProfile } from "@/lib/services/runtime-profile";

import { getMusicBrainzDsn } from "@/db/queries/cover-settings";
import type { ProviderConnectionError } from "@/lib/covers/types";
import { parseMusicBrainzDsn } from "./musicbrainz-dsn";

let current: { dsn: string; client: ReturnType<typeof postgres> } | null = null;
let poolQueue = Promise.resolve();

export async function getMusicBrainzClient(knownDsn?: string | null) {
  const maxConnections = getRuntimeProfile().musicBrainzConnections;
  if (maxConnections === 0) throw new Error("MUSICBRAINZ_DISABLED_FOR_RUNTIME_ROLE");
  const dsn = knownDsn === undefined ? await getMusicBrainzDsn() : knownDsn;
  const next = poolQueue.then(async () => {
    if (current && current.dsn !== dsn) {
      await current.client.end({ timeout: 2 });
      current = null;
    }

    if (current) return { client: current.client } as const;
    if (!dsn) return { error: "missing-credentials" } as const;

    const options = parseMusicBrainzDsn(dsn);
    if (!options) return { error: "invalid-credentials" } as const;

    const clientOptions = {
      // The driver supports host and port arrays at runtime, including IPv6 literals.
      host: [options.host],
      port: [options.port],
      database: options.database,
      user: options.user,
      pass: () => options.password,
      ssl: options.ssl,
      max: maxConnections,
      connect_timeout: 4,
      idle_timeout: 15,
      max_pipeline: 1,
      prepare: false,
      debug: false,
      fetch_types: false,
      onnotice: () => {},
      connection: {
        statement_timeout: 4000,
        default_transaction_read_only: true,
      },
    };
    const client = postgres(clientOptions as unknown as postgres.Options<Record<never, never>>);

    current = { dsn, client };
    return { client } as const;
  });

  poolQueue = next.then(() => {}, () => {});
  return next;
}

export async function checkMusicBrainzConnection(): Promise<ProviderConnectionError | null> {
  try {
    const result = await getMusicBrainzClient();
    if (result.error) return result.error;

    await result.client`SELECT 1`;
    return null;
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (code === "28P01" || code === "28000") return "invalid-credentials";
    if (code === "CONNECT_TIMEOUT" || code === "ETIMEDOUT" || code === "57014") return "timeout";
    return "unavailable";
  }
}

export async function closeMusicBrainzClient() {
  const closing = poolQueue.then(async () => {
    if (current) {
      await current.client.end({ timeout: 2 });
      current = null;
    }
  });
  poolQueue = closing.then(() => {}, () => {});
  await closing;
}
