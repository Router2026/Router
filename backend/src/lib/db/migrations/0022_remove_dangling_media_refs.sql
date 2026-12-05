-- 0022: remove six media references whose files do not exist in any storage.
--
-- Found while verifying the R2 move (0021): these keys return 404 on R2 and were
-- already missing from Supabase Storage before the copy, so they render as broken images.
-- All six were uploaded by user 103 (test uploads):
--   location_media 22, 26, 29, 30  (location 18524) -> rows deleted; each row is one media item.
--   community_pois 49, 50 (status 'rejected')      -> the URL is removed from photos; the POI is kept.
--
-- Rows are matched by id AND object key, so an id that points at something else in
-- another environment is left alone. Matching by key (not full URL) works both before
-- and after 0021. No foreign keys reference location_media or community_pois.
-- Idempotent: a second run finds nothing to change.

BEGIN;

DO $$
DECLARE
  media_deleted bigint;
  photos_cleaned bigint;
  remaining bigint;
BEGIN
  DELETE FROM router.location_media m
  USING (VALUES
    (22, 'pending/103/1781037771435-a2088224b5e83016.jpg'),
    (26, 'locations/18524/1781076490815-76a6c119812c0fec.jpg'),
    (29, 'locations/18524/1781187434410-8c9a78550899efd9.jpg'),
    (30, 'locations/18524/1781187449487-c8cf73cefc523491.jpg')
  ) AS d(id, object_key)
  WHERE m.id = d.id
    AND m.media_url LIKE '%/' || d.object_key;
  GET DIAGNOSTICS media_deleted = ROW_COUNT;

  UPDATE router.community_pois c
  SET photos = (
    SELECT coalesce(jsonb_agg(e ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(c.photos) WITH ORDINALITY AS a(e, ord)
    WHERE NOT (jsonb_typeof(e) = 'string' AND e #>> '{}' LIKE '%/' || d.object_key)
  )
  FROM (VALUES
    (49, 'pending/103/1780934481658-0jpw7d62jpq.jpg'),
    (50, 'pending/103/1781037814672-2f96a08b826ff2e8.jpg')
  ) AS d(id, object_key)
  WHERE c.id = d.id
    AND jsonb_typeof(c.photos) = 'array'
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(c.photos) p
      WHERE p LIKE '%/' || d.object_key
    );
  GET DIAGNOSTICS photos_cleaned = ROW_COUNT;

  -- Verify none of the six keys is still referenced by these rows.
  SELECT
      (SELECT count(*) FROM router.location_media
        WHERE id IN (22, 26, 29, 30)
          AND (media_url LIKE '%/pending/103/1781037771435-a2088224b5e83016.jpg'
            OR media_url LIKE '%/locations/18524/1781076490815-76a6c119812c0fec.jpg'
            OR media_url LIKE '%/locations/18524/1781187434410-8c9a78550899efd9.jpg'
            OR media_url LIKE '%/locations/18524/1781187449487-c8cf73cefc523491.jpg'))
    + (SELECT count(*) FROM router.community_pois
        WHERE id IN (49, 50)
          AND (photos::text LIKE '%/pending/103/1780934481658-0jpw7d62jpq.jpg%'
            OR photos::text LIKE '%/pending/103/1781037814672-2f96a08b826ff2e8.jpg%'))
  INTO remaining;

  RAISE NOTICE 'location_media rows deleted: %, community_pois photos cleaned: %',
    media_deleted, photos_cleaned;

  IF remaining > 0 THEN
    RAISE EXCEPTION '% dangling references remain; aborting', remaining;
  END IF;
END $$;

COMMIT;
