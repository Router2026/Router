-- 0032: shared trip links carry a key (lib/routes/share-link.ts).
--
-- Until now a route that was shared once (share_count > 0) was readable by anyone by id, and
-- ids are sequential, so every shared trip could be listed by counting. Now:
--   link_shared    the owner or a member turned link sharing on (Share button);
--                  "stop sharing" turns it off.
--   share_version  part of the link key; "stop sharing" bumps it so old links stop working.
--
-- Links sent before this migration have no key and stop opening for people outside the trip
-- (owners and members still see it; sharing again sends a working link). Decided on purpose.
-- share_count stays as a statistic and no longer grants access.
--
-- Apply manually (same as 0001–0031). Idempotent.
-- Rollback: ALTER TABLE router.routes DROP COLUMN link_shared, DROP COLUMN share_version;
--           (and deploy the code before this change).

ALTER TABLE router.routes
  ADD COLUMN IF NOT EXISTS link_shared   boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS share_version integer NOT NULL DEFAULT 1;
