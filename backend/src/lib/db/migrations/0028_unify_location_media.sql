-- 0028: one table for community photos and videos (location_media).
--
-- 1. Copy the approved rows of the old location_images table into location_media, so the
--    place page reads one table. Rows whose URL is already in location_media for the same
--    place are skipped. location_images stays in place (no reads after this) and can be
--    dropped later.
-- 2. Delete hidden (is_approved = FALSE) community media. The "remove" button only hid them,
--    and they still showed on the page; from now on removing deletes the row. Their storage
--    files are not touched here (orphans are harmless; deleteStoredMediaFile handles new ones).
-- 3. New uploads are visible right away: default is_approved to TRUE (the API already sets it).
-- 4. Community media saved as 'image' with a video URL becomes 'video'.
-- 5. Index for "newest community photo of a place" (card image when a place has no main image).
--
-- Apply manually (same as 0001–0027). Idempotent: a second run changes nothing.
-- Rollback: rows copied in step 1 can be told apart only by matching URLs with location_images;
-- the rows deleted in step 2 cannot be restored without a backup.

BEGIN;

INSERT INTO router.location_media
       (user_id, location_id, media_type, media_url, is_approved, approved_by, approved_at, created_at)
SELECT li.user_id, li.location_id, 'image', li.image_url, TRUE, li.approved_by,
       COALESCE(li.approved_at, li.created_at), li.created_at
FROM   router.location_images li
WHERE  li.is_approved = TRUE
  AND  li.image_url NOT LIKE 'data:%'
  AND  NOT EXISTS (
         SELECT 1 FROM router.location_media m
         WHERE  m.location_id = li.location_id AND m.media_url = li.image_url
       );

DELETE FROM router.location_media WHERE is_approved = FALSE;

ALTER TABLE router.location_media ALTER COLUMN is_approved SET DEFAULT TRUE;

-- Approving a new place copied its videos in as media_type 'image' (shown as broken photos).
UPDATE router.location_media SET media_type = 'video'
WHERE  media_type = 'image' AND media_url ~* '\.(mp4|webm|mov|avi|m4v)(\?|#|$)';

CREATE INDEX IF NOT EXISTS idx_location_media_newest_image
  ON router.location_media (location_id, created_at DESC)
  WHERE media_type = 'image' AND is_approved = TRUE;

COMMIT;
