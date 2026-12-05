-- 0023: precise coordinates for 19 locations that had rounded / approximate points, and two more
-- cross-source duplicates. (0021 and 0022 are taken by the media migrations.)
--
-- Part 1 — coordinates. The rows came from lists (parks.org.il, amudanan, KKL, beaches) with
-- coordinates rounded to 2 decimals (~1 km) or simply approximate. Each new point was matched
-- by a script with strict rules and then reviewed by hand:
--   * name: normalized names equal or >= 90% similar, and the same kind of place
--     ("עין X" must match an עין, "חוף X" a חוף, ...)
--   * Google Places: park / natural_feature / tourist_attraction, no business or admin types
--   * Wikidata: the item's instance-of was checked — settlements, stream lines and valley
--     centroids were rejected
--   * OSM: no administrative boundaries and no waterway lines
--   * shift up to 3 km, plus three reviewed exceptions (18412, 18086, 18027)
-- google_place_id is set where the match came from Google; for the others an existing id is kept
-- only if it was checked to be the same place (two wrong ones are cleared below).
--
-- Part 2 — duplicates confirmed by the same search (both copies matched the same place):
--   18377 'שמורת עין חד'      → keep 18498 'שמורת עין ח׳וד' (correct spelling)
--   18357 'פארק נחל ערוגות'   → keep 18327 'נחל ערוגות' (verified, Wikipedia description)
-- Same safety as 0019/0020: favorites move to the kept row, any other user data aborts.
--
-- Every row is matched by (id, name). Apply manually. Safe to re-run.
-- Rollback (part 1): the previous points were rounded list values; restore from backup.

BEGIN;

-- ── Part 1: coordinates ─────────────────────────────────────────────────────────────────────
CREATE TEMP TABLE fix_0023 (
  id int PRIMARY KEY, name text NOT NULL, lat numeric(10,7) NOT NULL, lng numeric(10,7) NOT NULL,
  place_id text
) ON COMMIT DROP;

INSERT INTO fix_0023 (id, name, lat, lng, place_id) VALUES
  (17997, 'גן השלושה (הסחנה)', 32.5071010, 35.4455200, 'ChIJYToi9sBeHBURv3cwPtkpxWo'),  -- google: גן השלושה, 161 m
  (18049, 'שמורת חולה', 33.0780556, 35.5983333, NULL),  -- wikidata: שמורת החולה (nature reserve), 266 m
  (18148, 'פארק מגידו', 32.5852778, 35.1855556, NULL),  -- wikidata: גן לאומי מגידו (nature reserve), 784 m
  (18038, 'חוף דור הבונים', 32.6503462, 34.9262967, 'ChIJCx8PCemgHRURkJSc35yJ85Q'),  -- google: חוף דור הבונים, 1008 m
  (18264, 'חוף אשדוד', 31.7921313, 34.6274292, 'ChIJTz37ZdGjAhURjoYoS08Fzx8'),  -- google: חוף אשדוד, 1475 m
  (18483, 'שמורת נחל עיוון', 33.2685225, 35.5780837, 'ChIJLbzYw--9HhURW8afVBt7blI'),  -- google: שמורת טבע נחל עיון, 1689 m
  (18055, 'שמורת הגמלא', 32.9056800, 35.7484590, 'ChIJB4JbCaoEHBURR3MBay-jHWU'),  -- google: שמורת טבע גמלא, 1749 m
  (18080, 'פארק לאומי אשקלון', 31.6678149, 34.5516841, 'ChIJIyFtEo2dAhURBdMvwxM6acU'),  -- google: פארק לאומי אשקלון, 1939 m
  (18152, 'פארק כורזים', 32.9122229, 35.5648923, 'ChIJc9vcD7wiHBURlShWqHq23Dk'),  -- google: גן לאומי כורזים, 1959 m
  (18137, 'שמורת תל אפק', 32.1051135, 34.9299653, NULL),  -- osm: תל אפק (historic=ruins), 1965 m
  (18256, 'חוף אכזיב', 33.0438439, 35.1010883, 'ChIJnQpsJ9_RHRURHWra6Ez66hc'),  -- google: חוף אכזיב, 1979 m
  (18347, 'פארק גן השלום', 31.9677118, 34.7934296, 'ChIJv_Fi1Wq0AhURevkNRIFEzMQ'),  -- google: גן השלום, 2076 m
  (18087, 'שמורת אכזיב', 33.0483790, 35.1021770, 'ChIJhQ8RmNzRHRURBrnE5ljLHIs'),  -- google: גן לאומי אכזיב, 2105 m
  (18367, 'שמורת תל בורנה', 31.6298220, 34.8732750, 'ChIJ-7MggzDrAhURpFlnLqEhaww'),  -- google: תל בורנה, 2265 m
  (18317, 'שמורת שדות ים', 32.4910558, 34.8886591, 'ChIJOcccgpANHRURvN2knieau-E'),  -- google: חוף שדות ים, 2478 m
  (18126, 'שמורת נחל נעמן', 32.9025810, 35.0930400, 'ChIJgfxY0gbJHRURCiVSMAC9Zcc'),  -- google: שמורת נחל נעמן, 2894 m
  (18412, 'חוף קליה', 31.7610016, 35.5038646, 'ChIJ1b6rk_U0AxURyabdVR3ZvhI'),  -- google: חוף קליה, 3428 m (reviewed)
  (18086, 'פארק רמת הנדיב', 32.5524325, 34.9454840, 'ChIJJf39TOELHRURIw_DqbefPXA'),  -- google: רמת הנדיב, 3094 m (reviewed)
  (18027, 'שמורת נחל הבשור', 31.1913889, 34.5891667, NULL);  -- wikidata: שמורת נחל הבשור (nature reserve), 5704 m (reviewed)

UPDATE router.locations l
SET latitude        = f.lat,
    longitude       = f.lng,
    geom            = ST_SetSRID(ST_MakePoint(f.lng, f.lat), 4326)::geography,
    google_place_id = COALESCE(f.place_id, l.google_place_id),
    coords_verified = TRUE,
    updated_at      = now()
FROM fix_0023 f
WHERE l.id = f.id AND l.name = f.name
  AND (l.latitude <> f.lat OR l.longitude <> f.lng OR NOT l.coords_verified);

-- Two of the non-Google rows carried an older google_place_id that points at a different place.
--   18027: ChIJ936w… is "HaBsor National Park (Eshkol Park)", ~13 km from the reserve
--   18049: ChIJScEH… is "Hula Valley" (the whole valley), ~4.5 km from the reserve
-- (18137 → Tel Afek NP and 18148 → Megiddo NP were checked and are correct.)
UPDATE router.locations SET google_place_id = NULL, updated_at = now()
WHERE (id = 18027 AND name = 'שמורת נחל הבשור' AND google_place_id = 'ChIJ936wXRKI_RQRZq9o3J57zZ0')
   OR (id = 18049 AND name = 'שמורת חולה'      AND google_place_id = 'ChIJScEHivWhHhURx-AmYtEkm7A');

-- ── Part 2: duplicates ──────────────────────────────────────────────────────────────────────
CREATE TEMP TABLE dup_0023 (
  id int PRIMARY KEY, name text NOT NULL, keep_id int NOT NULL, keep_name text NOT NULL
) ON COMMIT DROP;

INSERT INTO dup_0023 (id, name, keep_id, keep_name) VALUES
  (18377, 'שמורת עין חד',    18498, 'שמורת עין ח׳וד'),
  (18357, 'פארק נחל ערוגות', 18327, 'נחל ערוגות');

DELETE FROM dup_0023 c
WHERE NOT EXISTS (SELECT 1 FROM router.locations l WHERE l.id = c.id      AND l.name = c.name)
   OR NOT EXISTS (SELECT 1 FROM router.locations l WHERE l.id = c.keep_id AND l.name = c.keep_name);

-- Merge favorites into the kept row (drop the duplicate's favorite if the user already has the kept row).
DELETE FROM router.favorites f
USING dup_0023 c
WHERE f.location_id = c.id
  AND EXISTS (SELECT 1 FROM router.favorites k WHERE k.user_id = f.user_id AND k.location_id = c.keep_id);

UPDATE router.favorites f
SET location_id = c.keep_id
FROM dup_0023 c
WHERE f.location_id = c.id;

-- Guard: never delete a row that still carries user data.
DO $$
DECLARE refs int;
BEGIN
  SELECT
      (SELECT count(*) FROM router.favorites         x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_ratings  x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_media    x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_images   x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.reviews           x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.route_stops       x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.community_reports x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.plan_places       x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.route_suggestions x JOIN dup_0023 c ON c.id = x.location_id)
    + (SELECT count(*) FROM public.trip_locations    x JOIN dup_0023 c ON c.id = x.location_id)
  INTO refs;
  IF refs > 0 THEN
    RAISE EXCEPTION '0023: % user-data reference(s) point at rows marked for deletion; aborting', refs;
  END IF;
END $$;

DELETE FROM router.locations l
USING dup_0023 c
WHERE l.id = c.id AND l.name = c.name;

COMMIT;
