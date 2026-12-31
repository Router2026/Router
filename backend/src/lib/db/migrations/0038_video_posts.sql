-- 0038: the community videos table.
--
-- Migration 0001 defines video_posts, but the table is missing from the database, so
-- GET /api/videos answers 500. Same columns as 0001 and schema.ts. The demo rows of 0001 are left out:
-- they are invented videos with invented view counts.
--
-- Apply manually. Idempotent; safe to re-run, and it leaves an existing table as it is.
-- Rollback: DROP TABLE IF EXISTS router.video_posts;

CREATE TABLE IF NOT EXISTS router.video_posts (
  id            SERIAL PRIMARY KEY,
  title         VARCHAR(255) NOT NULL,
  description   TEXT,
  region        VARCHAR(100),
  uploader_name VARCHAR(255) NOT NULL DEFAULT 'אנונימי',
  video_url     TEXT,
  thumbnail_url TEXT,
  likes_count   INTEGER NOT NULL DEFAULT 0,
  views_count   INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE router.video_posts ENABLE ROW LEVEL SECURITY;
