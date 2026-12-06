/**
 * Storage sweep: delete uploaded files no row points at any more.
 *
 *   npx tsx scripts/cleanup-media.ts                 # dry run (default): report only, no changes
 *   npx tsx scripts/cleanup-media.ts --apply         # clear old rejected submissions, delete orphans
 *   options: --min-age-days=7 (files newer than this are kept: a form may still use them)
 *            --rejected-days=30 (rejected submissions keep their photos this long, so an
 *                                admin can still change their mind)
 *
 * What counts as "used": every column in MEDIA_URL_COLUMNS (location-media-service.ts).
 * Only R2 objects under locations/ and pending/ are considered; legacy Supabase Storage
 * files are not touched.
 *
 * Env is read from .env.local (the cloud DB and R2); variables already set in the shell
 * take precedence. Run the dry run first and read its report.
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });


function parseArgs(argv: string[]) {
  const num = (name: string, def: number) => {
    const v = argv.find(a => a.startsWith(`--${name}=`))?.split("=")[1];
    const n = v === undefined ? def : Number(v);
    if (!Number.isFinite(n) || n < 1) throw new Error(`--${name} must be a number >= 1`);
    return n;
  };
  return { apply: argv.includes("--apply"), minAgeDays: num("min-age-days", 7), rejectedDays: num("rejected-days", 30) };
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

async function main() {
  // Loaded after dotenv: raw-client reads DATABASE_URL when imported, and static imports run first.
  const { rawDb } = await import("../src/lib/db/raw-client");
  const { allReferencedMediaUrls } = await import("../src/lib/location-images/location-media-service");
  const { CLEANUP_PREFIXES, findOrphanObjects, isLocalDatabaseUrl } = await import("../src/lib/storage/media-cleanup");
  const { r2DeleteObjects, r2KeyFromUrl, r2ListObjects } = await import("../src/lib/storage/r2Client");

  const { apply, minAgeDays, rejectedDays } = parseArgs(process.argv.slice(2));
  // The bucket is shared with production: "unused" must be judged by the production DB.
  // R2_ENDPOINT (a local S3 server for tests) is the only case where a local DB is allowed.
  if (apply && isLocalDatabaseUrl(process.env.DATABASE_URL) && !process.env.R2_ENDPOINT) {
    throw new Error("refusing --apply: DATABASE_URL is a local database but R2 is the shared bucket");
  }
  console.log(`mode: ${apply ? "APPLY" : "dry run"} · min age ${minAgeDays} days · rejected after ${rejectedDays} days`);
  console.log(`db host: ${new URL(process.env.DATABASE_URL ?? "postgres://unset").hostname}`);

  // 1. Rejected submissions past the grace period give up their photos.
  const { rows: rejected } = await rawDb.query<{ id: number; photos: string[] }>(
    `SELECT id, photos FROM community_pois
     WHERE  status = 'rejected' AND reviewed_at < NOW() - make_interval(days => $1)
       AND  jsonb_typeof(photos) = 'array' AND jsonb_array_length(photos) > 0`,
    [rejectedDays],
  );
  const rejectedUrls = new Set(rejected.flatMap(r => r.photos));
  console.log(`rejected submissions with photos: ${rejected.length} (${rejectedUrls.size} photos)`);
  if (apply && rejected.length) {
    await rawDb.query(
      `UPDATE community_pois SET photos = '[]'::jsonb, updated_at = NOW() WHERE id = ANY($1::int[])`,
      [rejected.map(r => r.id)],
    );
  }

  // 2. Every URL a row points at (after step 1; a dry run leaves the rejected photos out by hand).
  const referenced = await allReferencedMediaUrls();
  if (!apply) for (const u of rejectedUrls) referenced.delete(u);
  const referencedKeys = new Set([...referenced].map(u => r2KeyFromUrl(u)).filter((k): k is string => !!k));
  console.log(`referenced URLs: ${referenced.size} (${referencedKeys.size} on R2)`);

  // 3. Stored objects nothing points at.
  const objects = (await Promise.all(CLEANUP_PREFIXES.map(p => r2ListObjects(p)))).flat();
  const orphans = findOrphanObjects(objects, referencedKeys, new Date(), minAgeDays);
  const total = orphans.reduce((n, o) => n + o.size, 0);
  console.log(`stored objects: ${objects.length} · orphans: ${orphans.length} (${mb(total)})`);
  for (const o of orphans.slice(0, 20)) console.log(`  ${o.key}  ${o.lastModified.toISOString().slice(0, 10)}  ${mb(o.size)}`);
  if (orphans.length > 20) console.log(`  … and ${orphans.length - 20} more`);

  if (!apply) { console.log("dry run: nothing changed. Re-run with --apply to delete."); return; }
  const failed = await r2DeleteObjects(orphans.map(o => o.key));
  console.log(`deleted: ${orphans.length - failed.length}${failed.length ? ` · failed: ${failed.join(", ")}` : ""}`);
}

main()
  .then(() => process.exit(0))
  .catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
