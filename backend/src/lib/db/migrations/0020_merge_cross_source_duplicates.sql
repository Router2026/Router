-- 0020: remove cross-source duplicates in router.locations, and rename 15139.
--
-- The same place was imported from more than one list (parks.org.il, amudanan, KKL, OSM),
-- usually with coordinates rounded to 2 decimals, so the copies sit 0.6–4 km apart.
-- Candidates: normalized name ("שמורת", "גן לאומי", "ה" etc. stripped) equal or very similar,
-- within 5 km. Only clear duplicates of the same feature are deleted here; a trail vs. the
-- reserve it runs through, or a forest vs. a historic site of the same name, are kept.
-- The kept row is the one with precise coordinates or the richer description.
--
-- Same safety as 0019: rows are matched by (id, name), and the migration aborts if a row
-- marked for deletion still has user data attached. Favorites and route stops are the
-- exceptions: they are moved to the kept row first (a favorite is dropped instead if the user
-- already favorited the kept row). In production, 18008 and 15330 are stops in saved routes.
--
-- Apply manually (same as 0001–0019). Safe to re-run.
-- Rollback: restore from backup; the rename is undone with
--   UPDATE router.locations SET name = 'מצפור' WHERE id = 15139 AND name = 'מצפור כרמית';

BEGIN;

CREATE TEMP TABLE cleanup_0020 (
  id int PRIMARY KEY, name text NOT NULL, keep_id int NOT NULL, keep_name text NOT NULL
) ON COMMIT DROP;

INSERT INTO cleanup_0020 (id, name, keep_id, keep_name) VALUES
  (18369, 'שמורת עין הבשור', 15879, 'עין בשור'),         --   0 m, amudanan copy of the OSM point
  (15330, 'הר החרמון',       17992, 'הר חרמון'),         --  66 m, identical description
  (18224, 'עין ג׳ידי',        17989, 'עין גדי'),          -- 618 m, spelling variant, rounded coords
  (18008, 'שמורת גמלא',      18055, 'שמורת הגמלא'),      -- 934 m, amudanan vs parks (has a favorite → moved)
  (18112, 'שמורת עין מבוע',  18072, 'שמורת עין מבוע'),   -- 2.2 km, same name twice in amudanan
  (18084, 'שמורת נחל בשור',  18027, 'שמורת נחל הבשור'),  -- 2.9 km, same reserve twice in parks
  (18382, 'שמורת עין הנציב', 18518, 'עין הנצי"ב'),        -- 3.9 km, keep the community row (precise)
  (18030, 'שמורת כרמל',      18139, 'שמורת הכרמל');      -- 2.6 km, keep the verified row

-- Only act where both the duplicate and the row we keep still exist with the expected names.
DELETE FROM cleanup_0020 c
WHERE NOT EXISTS (SELECT 1 FROM router.locations l WHERE l.id = c.id      AND l.name = c.name)
   OR NOT EXISTS (SELECT 1 FROM router.locations l WHERE l.id = c.keep_id AND l.name = c.keep_name);

-- Merge favorites into the kept row. uq_favorites_user_location is (user_id, location_id), so a
-- favorite the user already has on the kept row makes the duplicate's favorite redundant: drop it.
DELETE FROM router.favorites f
USING cleanup_0020 c
WHERE f.location_id = c.id
  AND EXISTS (SELECT 1 FROM router.favorites k WHERE k.user_id = f.user_id AND k.location_id = c.keep_id);

UPDATE router.favorites f
SET location_id = c.keep_id
FROM cleanup_0020 c
WHERE f.location_id = c.id;

-- Merge route stops into the kept row: a saved route that stops at the duplicate now stops at the
-- same place under the kept row. route_stops has no (route_id, location_id) uniqueness, and the
-- stop's order, time and poi_name are left as they are.
UPDATE router.route_stops rs
SET location_id = c.keep_id
FROM cleanup_0020 c
WHERE rs.location_id = c.id;

-- Guard: never delete a row that still carries user data (favorites and route stops were merged above).
DO $$
DECLARE refs int;
BEGIN
  SELECT
      (SELECT count(*) FROM router.favorites         x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_ratings  x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_media    x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.location_images   x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.reviews           x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.route_stops       x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.community_reports x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.plan_places       x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM router.route_suggestions x JOIN cleanup_0020 c ON c.id = x.location_id)
    + (SELECT count(*) FROM public.trip_locations    x JOIN cleanup_0020 c ON c.id = x.location_id)
  INTO refs;
  IF refs > 0 THEN
    RAISE EXCEPTION '0020: % user-data reference(s) point at rows marked for deletion; aborting', refs;
  END IF;
END $$;

DELETE FROM router.locations l
USING cleanup_0020 c
WHERE l.id = c.id AND l.name = c.name;

-- 15139: OSM viewpoint named only "מצפור" (ele 459 m), ~2 km from Karmit, north of Laqiya.
UPDATE router.locations
SET name = 'מצפור כרמית', updated_at = now()
WHERE id = 15139 AND name = 'מצפור';

COMMIT;
