// Data integrity check for the places catalogue. READ-ONLY unless a --fix flag and --confirm are given.
//
//   npx tsx scripts/data-integrity.ts --env .env.development.local            # report (local DB)
//   npx tsx scripts/data-integrity.ts --env .env.local --strict               # report; exit 1 on errors
//   npx tsx scripts/data-integrity.ts --env <file> --fix-shared-google --confirm
//   npx tsx scripts/data-integrity.ts --env <file> --fix-aliases --confirm
//
// The env file is required on purpose: .env.local is the production database.
//
// Checks
//   shared_google_place   one Google place id on several differently named locations. Its rating
//                         then shows on all of them (17 crater viewpoints had one rating).  ERROR
//   repeated_rating       the same (Google rating, rating count) on several locations.     ERROR
//   near_duplicate        two rows within 1.5 km whose names are the same or one letter apart
//                         ("שמורת טל דן" / "שמורת תל דן"). Review, then merge with
//                         deletion-candidates.ts + apply-deletions.ts (owner approval).    WARN
//   category_alias        category / difficulty values that are spellings of another value. WARN
//   default_values        how many rows carry the import defaults (difficulty "קל", 60 min). INFO
//   generated_text        descriptions the import wrote from category + region + its flags
//                         ("מעיין באזור נגב. יש במקום מים."). The place page hides them
//                         (frontend utils/generatedDescription.ts, same pattern).          INFO
//   team_ratings          Router ratings given by admin (team) accounts.                     INFO
//
// Fixes (each in one transaction, only with --confirm)
//   --fix-shared-google   clears the Google rating / details (not photos) on every row of a shared
//                         group, so no wrong rating shows. Run the admin Google refresh afterwards:
//                         it now gives a Google place to one location only.
//   --fix-aliases         rewrites alias categories / difficulties to the canonical value.
//
// Nothing here deletes a row.

import { config } from "dotenv";
import { Client } from "pg";
import { normalizeName } from "../src/lib/ai-route/text";
import { CATEGORY_ALIASES, DIFFICULTY_ALIASES } from "../src/lib/locations/aliases";

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const NEAR_M = 1500;

/** "שמורת טבע X" = "שמורת X" = "X"; same rule as deletion-candidates.ts. */
function canonical(name: string): string {
  return normalizeName(name).replace(/^(שמורת טבע|שמורת|גן לאומי) /, "").replace(/-/g, " ").trim();
}

/** Levenshtein distance, stopping early past 1 (only 0/1 matter here). */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function meters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

interface Loc { id: number; name: string; lat: number; lng: number; category: string }

async function main() {
  const envFile = arg("env");
  if (!envFile) throw new Error("usage: --env <dotenv file> [--strict] [--fix-shared-google|--fix-aliases --confirm]");
  config({ path: envFile, override: true });
  if (!process.env.DATABASE_URL) throw new Error(`DATABASE_URL missing in ${envFile}`);
  const host = new URL(process.env.DATABASE_URL).hostname;
  const local = ["localhost", "127.0.0.1"].includes(host);
  console.log(`Database: ${local ? "local" : "REMOTE"} (${host})\n`);

  const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: local ? false : { rejectUnauthorized: false } });
  await c.connect();
  let errors = 0;
  try {
    await c.query("SET search_path TO router, public");

    // ── shared_google_place ──
    const shared = (await c.query<{ google_place_id: string; ids: number[]; names: string[] }>(
      `SELECT google_place_id, array_agg(id ORDER BY id) ids, array_agg(name ORDER BY id) names
         FROM locations WHERE google_place_id IS NOT NULL
        GROUP BY 1 HAVING COUNT(*) > 1`,
    )).rows.filter((g) => new Set(g.names.map(normalizeName)).size > 1);
    const sharedRows = shared.reduce((n, g) => n + g.ids.length, 0);
    errors += shared.length;
    console.log(`[ERROR] shared_google_place: ${shared.length} Google places on ${sharedRows} differently named rows`);
    for (const g of shared.slice(0, 15)) console.log(`   ${g.google_place_id}: ${g.names.join(" | ")}`);

    // ── repeated_rating ──
    const repeated = (await c.query<{ google_rating: string; google_rating_count: number; names: string[] }>(
      `SELECT google_rating, google_rating_count, array_agg(name ORDER BY id) names
         FROM locations WHERE google_rating_count >= 50
        GROUP BY 1, 2 HAVING COUNT(DISTINCT lower(btrim(name))) > 1`,
    )).rows;
    errors += repeated.length;
    console.log(`\n[ERROR] repeated_rating: ${repeated.length} (rating, count) pairs shown on several places`);
    for (const r of repeated.slice(0, 15)) console.log(`   ★${r.google_rating} (${r.google_rating_count}): ${r.names.join(" | ")}`);

    // ── near_duplicate ──
    const locs = (await c.query<Loc>(
      `SELECT id, name, latitude::float8 lat, longitude::float8 lng, category FROM locations
        WHERE NOT (latitude = 0 AND longitude = 0)`,
    )).rows;
    const pairs: string[] = [];
    for (let i = 0; i < locs.length; i++) {
      const a = locs[i];
      const ca = canonical(a.name);
      for (let j = i + 1; j < locs.length; j++) {
        const b = locs[j];
        if (Math.abs(a.lat - b.lat) > 0.02 || Math.abs(a.lng - b.lng) > 0.02) continue;
        const cb = canonical(b.name);
        if (ca.length < 4 || cb.length < 4 || !withinOneEdit(ca, cb)) continue;
        const d = meters(a.lat, a.lng, b.lat, b.lng);
        if (d <= NEAR_M) pairs.push(`   #${a.id} "${a.name}"  ~  #${b.id} "${b.name}"  (${Math.round(d)} m${ca === cb ? ", same name" : ", one letter apart"})`);
      }
    }
    console.log(`\n[WARN] near_duplicate: ${pairs.length} pairs to review (merge with deletion-candidates.ts / apply-deletions.ts)`);
    for (const p of pairs.slice(0, 40)) console.log(p);

    // ── category_alias ──
    const cats = (await c.query<{ v: string; n: number }>(`SELECT category v, COUNT(*)::int n FROM locations GROUP BY 1`)).rows;
    const diffs = (await c.query<{ v: string; n: number }>(`SELECT difficulty v, COUNT(*)::int n FROM locations GROUP BY 1`)).rows;
    const aliasCats = cats.filter((r) => CATEGORY_ALIASES[r.v]);
    const aliasDiffs = diffs.filter((r) => DIFFICULTY_ALIASES[r.v]);
    console.log(`\n[WARN] category_alias: ${aliasCats.length + aliasDiffs.length} alias values`);
    for (const r of aliasCats) console.log(`   category "${r.v}" (${r.n}) → "${CATEGORY_ALIASES[r.v]}"`);
    for (const r of aliasDiffs) console.log(`   difficulty "${r.v}" (${r.n}) → "${DIFFICULTY_ALIASES[r.v]}"`);

    // ── default_values ──
    const total = locs.length || 1;
    const easy = diffs.find((r) => r.v === "קל")?.n ?? 0;
    const sixty = (await c.query<{ n: number }>(`SELECT COUNT(*)::int n FROM locations WHERE duration_minutes = 60`)).rows[0].n;
    console.log(`\n[INFO] default_values: difficulty "קל" on ${Math.round((easy / total) * 100)}% of rows, 60 min on ${Math.round((sixty / total) * 100)}%`);
    console.log(`       (import defaults: the app shows them only when difficulty_verified / duration_verified, migration 0033)`);

    // ── generated_text ── keep in step with frontend/src/utils/generatedDescription.ts
    const GENERATED_SQL = "^(אתר גיאולוגי|שמורת טבע|מעיין|נקודת תצפית|אתר היסטורי|יער|חוף|מסלול הליכה|נחל) באזור [^.]{2,30}\\.( רמת קושי מאתגרת\\.)?( יש במקום (מים וצל|מים|צל)\\.)?( נגיש\\.)?$";
    const generated = (await c.query<{ n: number }>(`SELECT COUNT(*)::int n FROM locations WHERE btrim(description) ~ $1`, [GENERATED_SQL])).rows[0].n;
    console.log(`\n[INFO] generated_text: ${generated} places have only an import-generated description (hidden on the place page)`);

    // ── team_ratings ──
    const team = (await c.query<{ n: number; places: number }>(
      `SELECT COUNT(*)::int n, COUNT(DISTINCT r.location_id)::int places
         FROM location_ratings r JOIN users u ON u.id = r.user_id WHERE u.is_admin`,
    )).rows[0];
    console.log(`\n[INFO] team_ratings: ${team.n} Router ratings on ${team.places} places come from admin accounts (owner decides whether they count)`);

    // ── fixes ──
    const confirm = flag("confirm");
    if (flag("fix-shared-google")) {
      const ids = shared.flatMap((g) => g.ids);
      console.log(`\n${confirm ? "APPLYING" : "DRY RUN"} fix-shared-google: clear Google rating/details on ${ids.length} rows`);
      if (confirm && ids.length) {
        await c.query("BEGIN");
        const { rowCount } = await c.query(
          `UPDATE locations
              SET google_place_id = NULL, google_rating = NULL, google_rating_count = NULL,
                  google_maps_uri = NULL, google_website = NULL, google_phone = NULL,
                  google_opening_hours = NULL, google_synced_at = NULL, updated_at = NOW()
            WHERE id = ANY($1::int[])`,
          [ids],
        );
        await c.query("COMMIT");
        console.log(`   cleared ${rowCount} rows. Next: admin → Google sync, scope "never_synced".`);
      }
    }
    if (flag("fix-aliases")) {
      console.log(`\n${confirm ? "APPLYING" : "DRY RUN"} fix-aliases`);
      if (confirm) {
        await c.query("BEGIN");
        for (const [from, to] of Object.entries(CATEGORY_ALIASES)) {
          const { rowCount } = await c.query(`UPDATE locations SET category = $2, updated_at = NOW() WHERE category = $1`, [from, to]);
          if (rowCount) console.log(`   category "${from}" → "${to}": ${rowCount}`);
        }
        for (const [from, to] of Object.entries(DIFFICULTY_ALIASES)) {
          const { rowCount } = await c.query(`UPDATE locations SET difficulty = $2, updated_at = NOW() WHERE difficulty = $1`, [from, to]);
          if (rowCount) console.log(`   difficulty "${from}" → "${to}": ${rowCount}`);
        }
        await c.query("COMMIT");
      }
    }
  } catch (err) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    await c.end();
  }
  if (flag("strict") && errors > 0) {
    console.error(`\n${errors} integrity errors`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
