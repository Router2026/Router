/**
 * One-time copy of every object in the Supabase Storage media bucket to Cloudflare R2.
 *
 *   npx tsx scripts/migrate-media-to-r2.ts                      # dry run (default): list + compare, no writes
 *   npx tsx scripts/migrate-media-to-r2.ts --execute            # really copy
 *   npx tsx scripts/migrate-media-to-r2.ts --prefix=pending/    # only keys under a prefix
 *   npx tsx scripts/migrate-media-to-r2.ts --limit=20           # first N objects (trial run)
 *   npx tsx scripts/migrate-media-to-r2.ts --concurrency=10     # parallel transfers (default 10)
 *
 * Source: SUPABASE_URL + SUPABASE_SERVICE_KEY (or SUPABASE_SERVICE_ROLE_KEY), bucket
 * SUPABASE_MEDIA_BUCKET (default location-media). Read-only: nothing is ever deleted
 * from Supabase Storage.
 * Destination: R2_* variables (see .env.example). Keys are copied unchanged, with the
 * source ContentType and an immutable CacheControl header.
 *
 * Idempotent: objects that already exist in R2 with the same size are skipped, so the
 * script can be re-run after the upload switch to catch late uploads.
 * The object list comes from the bucket itself, not the DB, so unreferenced files are
 * copied too and Supabase can later be emptied safely.
 * Env is read from .env.local; variables already set in the shell take precedence.
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getR2Client, getR2Config, IMMUTABLE_CACHE_CONTROL } from "../src/lib/storage/r2Client";

interface SourceObject {
  key: string;
  size: number | null;
  contentType: string | null;
}

interface Failure {
  key: string;
  stage: "head" | "download" | "upload";
  error: string;
}

type Outcome = "copied" | "would-copy" | "skipped" | "failed";

const LIST_PAGE_SIZE = 1000;
const MAX_ATTEMPTS = 3;

const EXT_CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  heic: "image/heic", heif: "image/heif", mp4: "video/mp4", webm: "video/webm",
  mov: "video/quicktime", avi: "video/x-msvideo",
};

function parseArgs(argv: string[]) {
  const get = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
  const positiveInt = (name: string, fallback?: number) => {
    const raw = get(name);
    if (raw === undefined) return fallback;
    const n = Number.parseInt(raw, 10);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`--${name} must be a positive integer`);
    return n;
  };
  return {
    execute: argv.includes("--execute"),
    prefix: (get("prefix") ?? "").replace(/^\/+/, ""),
    limit: positiveInt("limit"),
    concurrency: positiveInt("concurrency", 10)!,
  };
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
    }
  }
  throw lastErr;
}

/** Run tasks with at most `limit` in flight. */
async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

/**
 * Recursively list every object under `prefix`. Supabase's list() is one folder level
 * at a time: entries with a null id are folders.
 */
async function listAllObjects(
  supabase: SupabaseClient,
  bucket: string,
  prefix: string,
  concurrency: number,
): Promise<SourceObject[]> {
  const objects: SourceObject[] = [];
  let folders = [prefix.replace(/\/+$/, "")];

  while (folders.length) {
    const nextFolders: string[] = [];
    await runPool(folders, concurrency, async (folder) => {
      for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
        const { data, error } = await withRetry(async () => {
          const res = await supabase.storage.from(bucket).list(folder, {
            limit: LIST_PAGE_SIZE,
            offset,
            sortBy: { column: "name", order: "asc" },
          });
          if (res.error) throw res.error;
          return res;
        });
        if (error) throw error;
        for (const entry of data ?? []) {
          const key = folder ? `${folder}/${entry.name}` : entry.name;
          if (entry.id === null) {
            nextFolders.push(key);
          } else if (entry.name !== ".emptyFolderPlaceholder") {
            const meta = (entry.metadata ?? {}) as { size?: number; mimetype?: string };
            objects.push({ key, size: meta.size ?? null, contentType: meta.mimetype ?? null });
          }
        }
        if (!data || data.length < LIST_PAGE_SIZE) break;
      }
    });
    folders = nextFolders;
  }

  return objects.sort((a, b) => a.key.localeCompare(b.key));
}

function resolveContentType(obj: SourceObject): string {
  if (obj.contentType) return obj.contentType;
  const ext = obj.key.split(".").pop()?.toLowerCase() ?? "";
  return EXT_CONTENT_TYPES[ext] ?? "application/octet-stream";
}

/** Size of the object in R2, or null if it does not exist. */
async function headR2(bucket: string, key: string): Promise<number | null> {
  try {
    const res = await getR2Client().send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return res.ContentLength ?? 0;
  } catch (err: unknown) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return null;
    throw err;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing SUPABASE_URL and SUPABASE_SERVICE_KEY (or SUPABASE_SERVICE_ROLE_KEY)");
  }
  const sourceBucket = process.env.SUPABASE_MEDIA_BUCKET ?? "location-media";
  const r2 = getR2Config(); // Validates every R2_* variable up front, also in dry-run.

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log(`[media→r2] mode:        ${args.execute ? "EXECUTE (writes to R2)" : "dry-run (no writes)"}`);
  console.log(`[media→r2] source:      ${new URL(supabaseUrl).host} / ${sourceBucket}/${args.prefix}`);
  console.log(`[media→r2] destination: R2 bucket ${r2.bucket}${process.env.R2_ENDPOINT ? ` @ ${process.env.R2_ENDPOINT}` : ""}`);
  console.log(`[media→r2] concurrency: ${args.concurrency}`);

  const started = Date.now();
  let objects = await listAllObjects(supabase, sourceBucket, args.prefix, args.concurrency);
  console.log(`[media→r2] listed ${objects.length} objects in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (args.limit) objects = objects.slice(0, args.limit);

  const counts: Record<Outcome, number> = { copied: 0, "would-copy": 0, skipped: 0, failed: 0 };
  const failures: Failure[] = [];
  let bytesCopied = 0;
  let done = 0;

  const fail = (key: string, stage: Failure["stage"], err: unknown) => {
    counts.failed++;
    failures.push({ key, stage, error: errorMessage(err) });
  };

  await runPool(objects, args.concurrency, async (obj) => {
    try {
      let existingSize: number | null;
      try {
        existingSize = await withRetry(() => headR2(r2.bucket, obj.key));
      } catch (err) {
        return fail(obj.key, "head", err);
      }

      // Same size means a complete earlier copy (PutObject is atomic). A different
      // size means the source changed or something odd happened: copy again.
      if (existingSize !== null && (obj.size === null || existingSize === obj.size)) {
        counts.skipped++;
        return;
      }

      if (!args.execute) {
        counts["would-copy"]++;
        return;
      }

      let body: Buffer;
      try {
        body = await withRetry(async () => {
          const { data, error } = await supabase.storage.from(sourceBucket).download(obj.key);
          if (error || !data) throw error ?? new Error("empty download");
          return Buffer.from(await data.arrayBuffer());
        });
      } catch (err) {
        return fail(obj.key, "download", err);
      }

      try {
        await withRetry(() =>
          getR2Client().send(
            new PutObjectCommand({
              Bucket: r2.bucket,
              Key: obj.key,
              Body: body,
              ContentType: resolveContentType(obj),
              CacheControl: IMMUTABLE_CACHE_CONTROL,
            }),
          ),
        );
      } catch (err) {
        return fail(obj.key, "upload", err);
      }

      counts.copied++;
      bytesCopied += body.length;
    } finally {
      done++;
      if (done % 250 === 0 || done === objects.length) {
        console.log(`[media→r2] progress ${done}/${objects.length}`);
      }
    }
  });

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log("");
  console.log("[media→r2] ─── summary ───────────────────────────");
  console.log(`  objects considered: ${objects.length}`);
  if (args.execute) {
    console.log(`  copied:             ${counts.copied} (${(bytesCopied / 1024 / 1024).toFixed(1)} MB)`);
  } else {
    console.log(`  would copy:         ${counts["would-copy"]}`);
  }
  console.log(`  skipped (in R2):    ${counts.skipped}`);
  console.log(`  failed:             ${counts.failed}`);
  console.log(`  elapsed:            ${seconds}s`);

  if (failures.length) {
    const dir = path.resolve("logs");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `migrate-media-errors-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    writeFileSync(file, JSON.stringify(failures, null, 2));
    console.log(`  error log:          ${file}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[media→r2] fatal:", errorMessage(err));
  process.exit(1);
});
