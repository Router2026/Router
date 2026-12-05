// src/lib/storage/r2Client.ts
// Cloudflare R2 access (S3-compatible API) for user-uploaded media.
// All credentials come from environment variables; nothing secret lives in code.

import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

/** Uploaded keys never change content (timestamp + random suffix), so cache forever. */
export const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** Public base URL without a trailing slash, e.g. https://media.example.com */
  publicUrl: string;
}

/** Read and validate R2 settings. Throws a clear error listing every missing variable. */
export function getR2Config(): R2Config {
  const env = {
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
    R2_PUBLIC_URL: process.env.R2_PUBLIC_URL,
  };
  const missing = Object.entries(env).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    throw Object.assign(
      new Error(`R2 is not configured: missing ${missing.join(", ")}`),
      { code: "STORAGE_ERROR" },
    );
  }
  return {
    accountId: env.R2_ACCOUNT_ID!,
    accessKeyId: env.R2_ACCESS_KEY_ID!,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
    bucket: env.R2_BUCKET_NAME!,
    publicUrl: env.R2_PUBLIC_URL!.replace(/\/+$/, ""),
  };
}

let cachedClient: S3Client | null = null;

/** Lazily created so that importing this module never fails when R2 is unused. */
export function getR2Client(): S3Client {
  if (cachedClient) return cachedClient;
  const cfg = getR2Config();
  // R2_ENDPOINT is an optional override for local testing against an
  // S3-compatible server (e.g. MinIO). Production leaves it unset.
  const customEndpoint = process.env.R2_ENDPOINT?.trim();
  cachedClient = new S3Client({
    region: "auto",
    endpoint: customEndpoint || `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: Boolean(customEndpoint),
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
  return cachedClient;
}

/** Public URL for an object key. */
export function r2PublicUrlFor(key: string): string {
  return `${getR2Config().publicUrl}/${key.replace(/^\/+/, "")}`;
}

/**
 * Return the object key if the URL points at our R2 public domain, otherwise null.
 * Pure string check: does not require credentials, only R2_PUBLIC_URL.
 */
export function r2KeyFromUrl(url: string): string | null {
  const base = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
  if (!base || !url.startsWith(`${base}/`)) return null;
  const key = url.slice(base.length + 1).split(/[?#]/)[0];
  return key ? decodeURIComponent(key) : null;
}

export async function r2PutObject(
  key: string,
  body: Buffer,
  contentType: string,
): Promise<void> {
  await getR2Client().send(
    new PutObjectCommand({
      Bucket: getR2Config().bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: IMMUTABLE_CACHE_CONTROL,
    }),
  );
}

export async function r2DeleteObject(key: string): Promise<void> {
  await getR2Client().send(
    new DeleteObjectCommand({ Bucket: getR2Config().bucket, Key: key }),
  );
}
