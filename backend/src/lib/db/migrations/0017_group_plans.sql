-- 0017: group plans — organizing something together (a trip, a birthday, a team day out).
--
-- A plan moves through three stages: 'collecting' (everyone adds places to a shared list, like
-- a collaborative playlist, and likes the others'), 'deciding' (the organizers mark places in
-- or out and pick a date) and 'closed'. Alongside: date options people mark, RSVP, and a
-- "who brings what" list. Optionally linked to a route built from the chosen places.
--
-- plans:              the plan. The invite link is not stored: it is an HMAC of
--                     (plan id, invite_version) with a server secret, so organizers can always
--                     show it again and a database leak alone hands out no working links.
--                     A new link bumps invite_version; invite_enabled turns it off.
-- plan_members:       everyone in the plan, owner included (role 'owner'). Either a user
--                     (user_id) or a guest who joined with just a name (guest_token_hash — only
--                     a SHA-256 of the guest's token, which lives on their device).
-- plan_places:        the shared list. A place from `locations` or free text.
-- plan_place_likes:   one like per member per place.
-- plan_date_options / plan_date_votes: candidate days; each member answers yes or maybe.
-- plan_items:         who brings what.
--
-- Everything cascades from plans; removing a member removes their likes and votes, and keeps
-- the places and items they added (added_by / assignee become NULL).
-- Idempotent; safe to re-run.
-- Rollback:
--   DROP TABLE IF EXISTS router.plan_items, router.plan_date_votes, router.plan_date_options,
--                        router.plan_place_likes, router.plan_places, router.plan_members,
--                        router.plans;

CREATE TABLE IF NOT EXISTS router.plans (
  id              SERIAL PRIMARY KEY,
  owner_id        INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title           VARCHAR(80) NOT NULL,
  kind            VARCHAR(10) NOT NULL DEFAULT 'trip'
                  CHECK (kind IN ('trip', 'birthday', 'team', 'camping', 'other')),
  description     VARCHAR(500),
  stage           VARCHAR(10) NOT NULL DEFAULT 'collecting'
                  CHECK (stage IN ('collecting', 'deciding', 'closed')),
  chosen_date     DATE,
  -- What the AI planner needs to build the day (besides the places and votes).
  region_id       INTEGER REFERENCES router.regions(id) ON DELETE SET NULL,
  group_type      VARCHAR(10) CHECK (group_type IN ('solo', 'couple', 'family', 'friends')),
  route_id        INTEGER REFERENCES router.routes(id) ON DELETE SET NULL,
  invite_version  INTEGER NOT NULL DEFAULT 0,
  invite_enabled  BOOLEAN NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS router.plan_members (
  id                SERIAL PRIMARY KEY,
  plan_id           INTEGER NOT NULL REFERENCES router.plans(id) ON DELETE CASCADE,
  user_id           INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
  guest_name        VARCHAR(40),
  guest_token_hash  CHAR(64) UNIQUE,
  role              VARCHAR(6) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'co', 'member')),
  rsvp              VARCHAR(5) CHECK (rsvp IN ('yes', 'maybe', 'no')),
  plus_count        SMALLINT NOT NULL DEFAULT 0 CHECK (plus_count BETWEEN 0 AND 20),
  joined_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A member is a user or a guest, never both.
  CHECK ((user_id IS NOT NULL AND guest_token_hash IS NULL)
      OR (user_id IS NULL AND guest_token_hash IS NOT NULL AND guest_name IS NOT NULL)),
  -- Guests can't be organizers.
  CHECK (user_id IS NOT NULL OR role = 'member')
);
CREATE UNIQUE INDEX IF NOT EXISTS plan_members_user_uniq ON router.plan_members (plan_id, user_id) WHERE user_id IS NOT NULL;
-- "My plans" looks up by user.
CREATE INDEX IF NOT EXISTS plan_members_user_idx ON router.plan_members (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS plan_members_plan_idx ON router.plan_members (plan_id);

CREATE TABLE IF NOT EXISTS router.plan_places (
  id           SERIAL PRIMARY KEY,
  plan_id      INTEGER NOT NULL REFERENCES router.plans(id) ON DELETE CASCADE,
  location_id  INTEGER REFERENCES router.locations(id) ON DELETE CASCADE,
  custom_name  VARCHAR(80),
  note         VARCHAR(200),
  added_by     INTEGER REFERENCES router.plan_members(id) ON DELETE SET NULL,
  status       VARCHAR(7) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'chosen', 'dropped')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (location_id IS NOT NULL OR custom_name IS NOT NULL)
);
-- The same place once per plan.
CREATE UNIQUE INDEX IF NOT EXISTS plan_places_location_uniq ON router.plan_places (plan_id, location_id) WHERE location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS plan_places_plan_idx ON router.plan_places (plan_id);

CREATE TABLE IF NOT EXISTS router.plan_place_likes (
  place_id   INTEGER NOT NULL REFERENCES router.plan_places(id) ON DELETE CASCADE,
  member_id  INTEGER NOT NULL REFERENCES router.plan_members(id) ON DELETE CASCADE,
  PRIMARY KEY (place_id, member_id)
);

CREATE TABLE IF NOT EXISTS router.plan_date_options (
  id       SERIAL PRIMARY KEY,
  plan_id  INTEGER NOT NULL REFERENCES router.plans(id) ON DELETE CASCADE,
  day      DATE NOT NULL,
  UNIQUE (plan_id, day)
);

CREATE TABLE IF NOT EXISTS router.plan_date_votes (
  option_id  INTEGER NOT NULL REFERENCES router.plan_date_options(id) ON DELETE CASCADE,
  member_id  INTEGER NOT NULL REFERENCES router.plan_members(id) ON DELETE CASCADE,
  answer     VARCHAR(5) NOT NULL CHECK (answer IN ('yes', 'maybe')),
  PRIMARY KEY (option_id, member_id)
);

CREATE TABLE IF NOT EXISTS router.plan_items (
  id           SERIAL PRIMARY KEY,
  plan_id      INTEGER NOT NULL REFERENCES router.plans(id) ON DELETE CASCADE,
  title        VARCHAR(80) NOT NULL,
  assignee_id  INTEGER REFERENCES router.plan_members(id) ON DELETE SET NULL,
  done         BOOLEAN NOT NULL DEFAULT false,
  created_by   INTEGER REFERENCES router.plan_members(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_items_plan_idx ON router.plan_items (plan_id);

-- Backend connects as the table owner; RLS with no policies blocks the anon REST API (as in 0014).
ALTER TABLE router.plans             ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.plan_members      ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.plan_places       ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.plan_place_likes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.plan_date_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.plan_date_votes   ENABLE ROW LEVEL SECURITY;
ALTER TABLE router.plan_items        ENABLE ROW LEVEL SECURITY;
