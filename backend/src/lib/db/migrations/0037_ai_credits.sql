-- 0037: measuring what AI costs, limiting it, and a credit wallet. No payments and no prices.
--
-- router.app_settings       limits an admin can change without a deploy (lib/ai-credits/settings.ts)
-- router.ai_runs            one row per AI run: who, when, tokens, estimated cost, how it was paid for.
--                           Its id is also the proof that a saved route came from the AI planner.
-- router.ai_spend_days      money spent and reserved per day (Israel time). Every model call reserves its
--                           maximum first, so parallel runs can't pass the cap together.
-- router.ai_free_usage      free plans used per month. account_id is the oldest verified account of the
--                           same mailbox (see email_identity), so a second account shares the quota.
-- router.credit_wallets     balance per user; credit_entries has every movement behind it.
--                           The balance can go below zero: a credit already spent is still taken back
--                           when the content it was given for is deleted.
-- router.account_devices    a random id the browser keeps, hashed: which accounts share a device.
-- router.routes             review_status (NULL = published before this, or never), reviewed_by/at
-- router.location_media     reviewed_at/by: a person looked at the photo (uploads are shown at once, which
--                           is not a review); filled_gap: the place had no photo when it was uploaded.
--
-- Ready for later, unused now: credit_entries.reason accepts 'purchase' and 'subscription', with
-- external_ref for a provider's payment id; router.subscriptions exists since 0034.
--
-- Run before deploying: without these tables the code keeps AI off, since it can't count the money.
-- Apply manually (same as 0001–0036). Idempotent; safe to re-run.
-- Rollback:
--   DROP TABLE IF EXISTS router.credit_entries, router.credit_wallets, router.ai_free_usage,
--     router.ai_spend_days, router.ai_runs, router.app_settings, router.account_devices;
--   DROP FUNCTION IF EXISTS router.email_identity(text);
--   ALTER TABLE router.routes DROP COLUMN IF EXISTS review_status, DROP COLUMN IF EXISTS reviewed_by, DROP COLUMN IF EXISTS reviewed_at;
--   ALTER TABLE router.location_media DROP COLUMN IF EXISTS reviewed_at, DROP COLUMN IF EXISTS reviewed_by, DROP COLUMN IF EXISTS filled_gap;

CREATE TABLE IF NOT EXISTS router.app_settings (
  key        varchar(60) PRIMARY KEY,
  value      numeric(12,4) NOT NULL CHECK (value >= 0),
  updated_by integer REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS router.ai_runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       integer REFERENCES public.users(id) ON DELETE SET NULL,
  kind          varchar(30) NOT NULL,
  -- 'free' | 'credit' | 'none' (not charged to the user: an admin, or a small helper call)
  paid_with     varchar(10) NOT NULL DEFAULT 'none' CHECK (paid_with IN ('free', 'credit', 'none')),
  status        varchar(10) NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'failed')),
  model         varchar(80),
  calls         integer NOT NULL DEFAULT 0,
  input_tokens  integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd      numeric(12,6) NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);
CREATE INDEX IF NOT EXISTS ai_runs_created_idx ON router.ai_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_runs_user_idx ON router.ai_runs (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS router.ai_spend_days (
  day          date PRIMARY KEY,
  spent_usd    numeric(12,6) NOT NULL DEFAULT 0,
  reserved_usd numeric(12,6) NOT NULL DEFAULT 0,
  warned_at    timestamptz,
  stopped_at   timestamptz
);

CREATE TABLE IF NOT EXISTS router.ai_free_usage (
  account_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  month      date NOT NULL,
  used       integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  PRIMARY KEY (account_id, month)
);

CREATE TABLE IF NOT EXISTS router.credit_wallets (
  user_id    integer PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  balance    integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS router.credit_entries (
  id           bigserial PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  amount       integer NOT NULL CHECK (amount <> 0),
  reason       varchar(30) NOT NULL CHECK (reason IN (
                 'route_approved', 'report_verified', 'photos_approved',
                 'ai_plan', 'ai_plan_refund', 'admin', 'purchase', 'subscription')),
  -- What it was for: 'route:12', 'report:7', 'photos', 'run:<uuid>'. Text, so it outlives the content.
  ref          varchar(60),
  note         varchar(300),
  admin_id     integer REFERENCES public.users(id) ON DELETE SET NULL,
  external_ref varchar(255),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS credit_entries_user_idx ON router.credit_entries (user_id, id DESC);
CREATE INDEX IF NOT EXISTS credit_entries_ref_idx ON router.credit_entries (user_id, reason, ref);
CREATE UNIQUE INDEX IF NOT EXISTS credit_entries_external_once ON router.credit_entries (external_ref) WHERE external_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS router.account_devices (
  user_id     integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_hash char(64) NOT NULL,
  last_seen   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_hash)
);
CREATE INDEX IF NOT EXISTS account_devices_hash_idx ON router.account_devices (device_hash);

-- The mailbox behind an address: "Dana.K+trip@googlemail.com" and "danak@gmail.com" are one inbox.
CREATE OR REPLACE FUNCTION router.email_identity(email text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT CASE WHEN domain IN ('gmail.com', 'googlemail.com')
              THEN replace(local, '.', '') || '@gmail.com'
              ELSE local || '@' || domain END
  FROM (SELECT split_part(split_part(lower(trim(email)), '@', 1), '+', 1) AS local,
               split_part(lower(trim(email)), '@', 2) AS domain) e
$$;

ALTER TABLE router.routes
  ADD COLUMN IF NOT EXISTS review_status varchar(10),
  ADD COLUMN IF NOT EXISTS reviewed_by   integer REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at   timestamptz;
DO $$ BEGIN
  ALTER TABLE router.routes ADD CONSTRAINT routes_review_status_check CHECK (review_status IN ('pending', 'approved', 'rejected'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS routes_review_pending_idx ON router.routes (created_at) WHERE review_status = 'pending';

ALTER TABLE router.location_media
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by integer REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS filled_gap  boolean NOT NULL DEFAULT false;

ALTER TABLE router.app_settings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.ai_runs         ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.ai_spend_days   ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.ai_free_usage   ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.credit_wallets  ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.credit_entries  ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.account_devices ENABLE ROW LEVEL SECURITY;
