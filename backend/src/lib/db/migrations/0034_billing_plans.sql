-- 0034: groundwork for paid plans. Router is free; nothing reads these columns until
-- PAYMENTS_ENABLED=true (lib/billing/entitlements.ts), so applying it changes nothing for users.
--
--   users.plan             'free' (default for everyone) or 'pro'
--   users.plan_expires_at  end of the paid period; NULL = no end (free, or a plan given by hand)
--   subscriptions          one row per provider subscription, written by the provider's webhook
--                          once a provider is chosen. (provider, provider_subscription_id) is
--                          unique so a repeated webhook updates the row instead of adding one.
--
-- users lives in public (see 0015); subscriptions goes with the app tables in router.
-- Apply manually (same as 0001–0033). Idempotent.
-- Rollback:
--   DROP TABLE IF EXISTS router.subscriptions;
--   ALTER TABLE public.users DROP COLUMN IF EXISTS plan, DROP COLUMN IF EXISTS plan_expires_at;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS plan varchar(20) NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS plan_expires_at timestamptz;

DO $$ BEGIN
  ALTER TABLE public.users ADD CONSTRAINT users_plan_check CHECK (plan IN ('free', 'pro'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS router.subscriptions (
  id                        serial PRIMARY KEY,
  user_id                   integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider                  varchar(30) NOT NULL,
  provider_customer_id      varchar(255),
  provider_subscription_id  varchar(255) NOT NULL,
  plan                      varchar(20) NOT NULL CHECK (plan IN ('free', 'pro')),
  status                    varchar(20) NOT NULL CHECK (status IN ('active', 'past_due', 'canceled', 'expired')),
  current_period_end        timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subscription_id)
);
CREATE INDEX IF NOT EXISTS subscriptions_user_id_idx ON router.subscriptions (user_id);

-- Only the server (service role) touches billing rows; RLS on with no policies blocks the anon key.
ALTER TABLE router.subscriptions ENABLE ROW LEVEL SECURITY;
