import { createHash, createHmac } from "node:crypto";
import type { Readable } from "node:stream";

import {
  buildMissingServiceConfigHealthCheck,
  buildServiceHealthCheck,
  getErrorMessage,
  type ServiceHealthCheck,
} from "./health";

type S3StorageEnv = {
  S3_ENDPOINT?: string;
  S3_REGION?: string;
  S3_BUCKET?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  S3_FORCE_PATH_STYLE?: string;
  S3_PUBLIC_BASE_URL?: string;
};

export type S3StorageConfig = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  publicBaseUrl: string | null;
};

function readStorageEnv(): S3StorageEnv {
  return {
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_REGION: process.env.S3_REGION,
    S3_BUCKET: process.env.S3_BUCKET,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE,
    S3_PUBLIC_BASE_URL: process.env.S3_PUBLIC_BASE_URL,
  };
}

function normalizeOptionalEnvValue(value: string | undefined) {
  const trimmedValue = value?.trim();

  return trimmedValue ? trimmedValue : null;
}

function parseBooleanEnvValue(value: string | undefined) {
  return value === "1" || value?.toLowerCase() === "true";
}

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function trimLeadingSlash(value: string) {
  return value.replace(/^\/+/, "");
}

function isAbsoluteUrl(value: string) {
  return /^https?:\/\//i.test(value);
}

function encodeS3Path(path: string) {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function resolveLocalCoverPath(objectKey: string) {
  return `/covers/${encodeS3Path(trimLeadingSlash(objectKey.trim()))}`;
}

function sha256Hex(value: Buffer | string) {
  return createHash("sha256").update(value).digest("hex");
}

function hmacSha256(key: Buffer | string, value: string) {
  return createHmac("sha256", key).update(value).digest();
}

function formatAmzDate(date: Date) {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function getDateStamp(amzDate: string) {
  return amzDate.slice(0, 8);
}

function getSigningKey(secretAccessKey: string, dateStamp: string, region: string) {
  const dateKey = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const regionKey = hmacSha256(dateKey, region);
  const serviceKey = hmacSha256(regionKey, "s3");

  return hmacSha256(serviceKey, "aws4_request");
}

function getS3ObjectUrl(config: S3StorageConfig, objectKey: string) {
  const normalizedObjectKey = trimLeadingSlash(objectKey.trim());
  const encodedObjectKey = encodeS3Path(normalizedObjectKey);

  if (config.forcePathStyle) {
    return new URL(`${config.endpoint}/${config.bucket}/${encodedObjectKey}`);
  }

  const endpointUrl = new URL(config.endpoint);
  endpointUrl.hostname = `${config.bucket}.${endpointUrl.hostname}`;
  endpointUrl.pathname = `/${encodedObjectKey}`;

  return endpointUrl;
}

function getS3BucketUrl(config: S3StorageConfig) {
  if (config.forcePathStyle) {
    return new URL(`${config.endpoint}/${config.bucket}`);
  }

  const endpointUrl = new URL(config.endpoint);
  endpointUrl.hostname = `${config.bucket}.${endpointUrl.hostname}`;
  endpointUrl.pathname = "/";

  return endpointUrl;
}

export function getS3StorageConfig(env: S3StorageEnv = readStorageEnv()): S3StorageConfig | null {
  const endpoint = normalizeOptionalEnvValue(env.S3_ENDPOINT);
  const bucket = normalizeOptionalEnvValue(env.S3_BUCKET);
  const accessKeyId = normalizeOptionalEnvValue(env.S3_ACCESS_KEY_ID);
  const secretAccessKey = normalizeOptionalEnvValue(env.S3_SECRET_ACCESS_KEY);
  const publicBaseUrl = normalizeOptionalEnvValue(env.S3_PUBLIC_BASE_URL);

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return {
    endpoint: trimTrailingSlash(endpoint),
    region: normalizeOptionalEnvValue(env.S3_REGION) ?? "us-east-1",
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: parseBooleanEnvValue(env.S3_FORCE_PATH_STYLE),
    publicBaseUrl: publicBaseUrl ? trimTrailingSlash(publicBaseUrl) : null,
  };
}

export function getCoverObjectPublicUrl(
  objectKey: string,
  env: S3StorageEnv = readStorageEnv(),
) {
  const normalizedObjectKey = trimLeadingSlash(objectKey.trim());

  if (!normalizedObjectKey) {
    return null;
  }

  const config = getS3StorageConfig(env);

  if (!config) {
    return null;
  }

  const publicBaseUrl = trimTrailingSlash(
    config.publicBaseUrl ?? `${config.endpoint}/${config.bucket}`,
  );

  return `${publicBaseUrl}/${normalizedObjectKey}`;
}

export function resolveCoverUrl(coverUrl: string | null) {
  const normalizedCoverUrl = coverUrl?.trim();

  if (!normalizedCoverUrl) {
    return null;
  }

  if (isAbsoluteUrl(normalizedCoverUrl)) {
    return normalizedCoverUrl;
  }

  return resolveLocalCoverPath(normalizedCoverUrl);
}

function buildS3AuthorizationHeader(input: {
  config: S3StorageConfig;
  method: "DELETE" | "GET" | "HEAD" | "PUT";
  url: URL;
  amzDate: string;
  payloadHash: string;
  contentType?: string;
  ifNoneMatch?: "*";
}) {
  const dateStamp = getDateStamp(input.amzDate);
  const host = input.url.host;
  const signedHeaders = [input.contentType ? "content-type" : null, "host", input.ifNoneMatch ? "if-none-match" : null, "x-amz-content-sha256", "x-amz-date"].filter(Boolean).join(";");
  const canonicalHeaders = [
    input.contentType ? `content-type:${input.contentType}` : null,
    `host:${host}`,
    input.ifNoneMatch ? `if-none-match:${input.ifNoneMatch}` : null,
    `x-amz-content-sha256:${input.payloadHash}`,
    `x-amz-date:${input.amzDate}`,
    "",
  ]
    .filter((header): header is string => header !== null)
    .join("\n");
  const canonicalRequest = [
    input.method,
    input.url.pathname,
    Array.from(input.url.searchParams.entries())
      .map(([key, value]) => [encodeURIComponent(key), encodeURIComponent(value)] as const)
      .sort(([keyA, valueA], [keyB, valueB]) => keyA < keyB ? -1 : keyA > keyB ? 1 : valueA < valueB ? -1 : valueA > valueB ? 1 : 0)
      .map(([key, value]) => `${key}=${value}`).join("&"),
    canonicalHeaders,
    signedHeaders,
    input.payloadHash,
  ].join("\n");
  const credentialScope = `${dateStamp}/${input.config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    input.amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = createHmac(
    "sha256",
    getSigningKey(input.config.secretAccessKey, dateStamp, input.config.region),
  )
    .update(stringToSign)
    .digest("hex");

  return [
    `AWS4-HMAC-SHA256 Credential=${input.config.accessKeyId}/${credentialScope}`,
    `SignedHeaders=${signedHeaders}`,
    `Signature=${signature}`,
  ].join(", ");
}

export async function fetchS3Object(input: {
  objectKey: string;
  range?: string;
  env?: S3StorageEnv;
  signal?: AbortSignal;
}) {
  const config = getS3StorageConfig(input.env);

  if (!config) {
    return null;
  }

  const url = getS3ObjectUrl(config, input.objectKey);
  const amzDate = formatAmzDate(new Date());
  const payloadHash = sha256Hex("");
  const response = await fetch(url, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(input.signal ? [input.signal] : [])]),
    headers: {
      ...(input.range ? { Range: input.range } : {}),
      Authorization: buildS3AuthorizationHeader({
        config,
        method: "GET",
        url,
        amzDate,
        payloadHash,
      }),
      "X-Amz-Content-Sha256": payloadHash,
      "X-Amz-Date": amzDate,
    },
  });

  if (input.range && response.status === 416) return response;
  if (!response.ok) {
    return null;
  }

  return response;
}

export type S3ObjectProbeResult =
  | { status: "exists" }
  | { status: "missing" }
  | { status: "error"; code: string; retryable: boolean; fatal: boolean };

/** Probe the object itself: bucket listing permissions are deliberately unnecessary. */
export async function probeS3Object(input: {
  objectKey: string;
  env?: S3StorageEnv;
  signal?: AbortSignal;
}): Promise<S3ObjectProbeResult> {
  const failure = (code: string, retryable = false): S3ObjectProbeResult =>
    ({ status: "error", code, retryable, fatal: !retryable });
  const config = getS3StorageConfig(input.env);
  if (!config) return failure("StorageNotConfigured");
  const signal = AbortSignal.any([AbortSignal.timeout(10_000), ...(input.signal ? [input.signal] : [])]);
  try {
    const url = getS3ObjectUrl(config, input.objectKey);
    if (url.protocol !== "https:" && url.protocol !== "http:") return failure("InvalidStorageConfig");
    const request = (method: "HEAD" | "GET") => {
      const amzDate = formatAmzDate(new Date());
      const payloadHash = sha256Hex("");
      return fetch(url, { method, redirect: "manual", signal, headers: {
        Authorization: buildS3AuthorizationHeader({ config, method, url, amzDate, payloadHash }),
        "X-Amz-Content-Sha256": payloadHash, "X-Amz-Date": amzDate,
      } });
    };
    let response = await request("HEAD");
    if (response.ok) { await response.body?.cancel(); return { status: "exists" }; }
    const headerCode = response.headers.get("x-amz-error-code");
    if (headerCode === "NoSuchBucket") return failure(headerCode);
    if (response.status === 404 && headerCode === "NoSuchKey") return { status: "missing" };
    if (response.status === 404) {
      await response.body?.cancel();
      response = await request("GET");
      if (response.ok) { await response.body?.cancel(); return { status: "exists" }; }
      // Bound error XML even when a proxy returns an unexpected or unbounded body.
      const reader = response.body?.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      if (reader) {
        try {
          while (length < 16_384) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value.subarray(0, 16_384 - length));
            length += value.byteLength;
          }
        } finally { await reader.cancel(); }
      }
      const code = Buffer.concat(chunks).toString("utf8").match(/<Code>\s*([^<]+)\s*<\/Code>/)?.[1]?.trim();
      if (code === "NoSuchBucket") return failure(code);
      if (response.status === 404 && code === "NoSuchKey") return { status: "missing" };
      return failure(code ?? `Http${response.status}`, response.status === 429 || response.status >= 500);
    }
    await response.body?.cancel();
    return failure(headerCode ?? `Http${response.status}`, response.status === 429 || response.status >= 500);
  } catch (error) {
    if (error instanceof TypeError && /invalid url/i.test(error.message)) return failure("InvalidStorageConfig");
    return failure(signal.aborted ? "AbortedOrTimeout" : "NetworkError", true);
  }
}

export class S3BucketAccessError extends Error {
  readonly retryable: boolean;

  constructor(status: number) {
    super("Cannot inspect S3 bucket access settings.");
    this.name = "S3BucketAccessError";
    this.retryable = status >= 500 || status === 429;
  }
}

export async function getS3BucketAccessSettings(input: { env?: S3StorageEnv; signal?: AbortSignal }) {
  const config = getS3StorageConfig(input.env);
  if (!config) throw new S3BucketAccessError(400);
  const storageConfig = config;
  async function readSetting(setting: "policy" | "acl") {
    const url = getS3BucketUrl(storageConfig);
    url.searchParams.set(setting, "");
    const amzDate = formatAmzDate(new Date());
    const payloadHash = sha256Hex("");
    const response = await fetch(url, {
      signal: input.signal,
      headers: {
        Authorization: buildS3AuthorizationHeader({ config: storageConfig, method: "GET", url, amzDate, payloadHash }),
        "X-Amz-Content-Sha256": payloadHash,
        "X-Amz-Date": amzDate,
      },
    });
    const body = await response.text();
    if (setting === "policy" && response.status === 404 && body.includes("<Code>NoSuchBucketPolicy</Code>")) return null;
    if (!response.ok) throw new S3BucketAccessError(response.status);
    return body;
  }
  const [policy, acl] = await Promise.all([readSetting("policy"), readSetting("acl")]);
  try {
    return { bucket: config.bucket, policy: policy === null ? { Statement: [] } : JSON.parse(policy) as unknown, acl: acl! };
  } catch {
    throw new S3BucketAccessError(400);
  }
}

export async function checkMinioHealth(): Promise<ServiceHealthCheck> {
  const startedAt = Date.now();
  const config = getS3StorageConfig();

  if (!config) {
    return buildMissingServiceConfigHealthCheck({
      code: "minio",
      name: "MinIO / S3",
      message: "S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID или S3_SECRET_ACCESS_KEY не заданы.",
    });
  }

  try {
    const url = getS3BucketUrl(config);
    const amzDate = formatAmzDate(new Date());
    const payloadHash = sha256Hex("");
    const response = await fetch(url, {
      method: "HEAD",
      headers: {
        Authorization: buildS3AuthorizationHeader({
          config,
          method: "HEAD",
          url,
          amzDate,
          payloadHash,
        }),
        "X-Amz-Content-Sha256": payloadHash,
        "X-Amz-Date": amzDate,
      },
    });

    if (!response.ok) {
      return buildServiceHealthCheck({
        code: "minio",
        name: "MinIO / S3",
        status: "unhealthy",
        message: `Бакет недоступен, статус ${response.status}.`,
        startedAt,
      });
    }

    return buildServiceHealthCheck({
      code: "minio",
      name: "MinIO / S3",
      status: "healthy",
      message: "Бакет доступен.",
      startedAt,
    });
  } catch (error) {
    return buildServiceHealthCheck({
      code: "minio",
      name: "MinIO / S3",
      status: "unhealthy",
      message: getErrorMessage(error),
      startedAt,
    });
  }
}

export class S3UploadError extends Error {
  constructor(readonly status: number) {
    super(`S3 upload failed with status ${status}.`);
    this.name = "S3UploadError";
  }
}

export async function uploadS3Object(input: {
  objectKey: string;
  body: Buffer;
  contentType: string;
  env?: S3StorageEnv;
  signal?: AbortSignal;
  ifNoneMatch?: "*";
}) {
  const config = getS3StorageConfig(input.env);

  if (!config) {
    throw new S3UploadError(400);
  }

  let url: URL;
  try {
    url = getS3ObjectUrl(config, input.objectKey);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Invalid storage protocol");
  } catch { throw new S3UploadError(400); }
  const amzDate = formatAmzDate(new Date());
  const payloadHash = sha256Hex(input.body);
  const response = await fetch(url, {
    method: "PUT",
    redirect: "error",
    signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(input.signal ? [input.signal] : [])]),
    headers: {
      Authorization: buildS3AuthorizationHeader({
        config,
        method: "PUT",
        url,
        amzDate,
        payloadHash,
        contentType: input.contentType,
        ifNoneMatch: input.ifNoneMatch,
      }),
      ...(input.ifNoneMatch ? { "If-None-Match": input.ifNoneMatch } : {}),
      "Content-Type": input.contentType,
      "X-Amz-Content-Sha256": payloadHash,
      "X-Amz-Date": amzDate,
    },
    body: new Uint8Array(input.body),
  });

  if (!response.ok) {
    throw new S3UploadError(response.status);
  }
}

export async function uploadS3ObjectStream(input: {
  objectKey: string;
  body: ReadableStream<Uint8Array> | Readable;
  contentLength: number;
  contentType: string;
  payloadHash: string;
  env?: S3StorageEnv;
  signal?: AbortSignal;
}) {
  const config = getS3StorageConfig(input.env);
  if (!config) throw new Error("S3 storage is not configured.");
  const url = getS3ObjectUrl(config, input.objectKey);
  const amzDate = formatAmzDate(new Date());
  const response = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: buildS3AuthorizationHeader({ config, method: "PUT", url, amzDate, payloadHash: input.payloadHash, contentType: input.contentType }),
      "Content-Length": String(input.contentLength),
      "Content-Type": input.contentType,
      "X-Amz-Content-Sha256": input.payloadHash,
      "X-Amz-Date": amzDate,
    },
    body: input.body as BodyInit,
    duplex: "half",
    signal: input.signal,
  } as RequestInit & { duplex: "half" });
  if (!response.ok) throw new Error(`S3 upload failed with status ${response.status}.`);
}

export async function deleteS3Object(input: {
  objectKey: string;
  env?: S3StorageEnv;
}) {
  const config = getS3StorageConfig(input.env);

  if (!config) {
    throw new Error("S3 storage is not configured.");
  }

  const url = getS3ObjectUrl(config, input.objectKey);
  const amzDate = formatAmzDate(new Date());
  const payloadHash = sha256Hex("");
  const response = await fetch(url, {
    method: "DELETE",
    headers: {
      Authorization: buildS3AuthorizationHeader({
        config,
        method: "DELETE",
        url,
        amzDate,
        payloadHash,
      }),
      "X-Amz-Content-Sha256": payloadHash,
      "X-Amz-Date": amzDate,
    },
  });

  if (!response.ok && response.status !== 404) {
    throw new Error(`S3 delete failed with status ${response.status}.`);
  }
}
