-- 0033: tell a person's difficulty / visit length apart from the import defaults.
--
-- The importers filled almost every place with difficulty 'קל' and 60 minutes, and the app showed
-- them as facts ("60 דק׳ · קל" everywhere). The values stay (the planners still use them as a
-- rough guess); the app now shows them only when a person set them:
--   difficulty_verified  set by an admin edit or a community submission
--   duration_verified    same, for duration_minutes
-- Backfill: community places (source = 'community') — their values come from the person who
-- added them. Import rows stay unverified; admins verify them by editing (any edit of the field).
--
-- Apply manually (same as 0001–0032). Idempotent.
-- Rollback: ALTER TABLE router.locations DROP COLUMN difficulty_verified, DROP COLUMN duration_verified;

ALTER TABLE router.locations
  ADD COLUMN IF NOT EXISTS difficulty_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS duration_verified   boolean NOT NULL DEFAULT false;

UPDATE router.locations
   SET difficulty_verified = difficulty IS NOT NULL,
       duration_verified   = duration_minutes IS NOT NULL
 WHERE source = 'community'
   AND NOT difficulty_verified AND NOT duration_verified;
