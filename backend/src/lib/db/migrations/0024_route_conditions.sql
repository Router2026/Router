-- 0024: route conditions — the weather and safety the trip agents found for the trip day.
--
-- routes.conditions: JSON written by the route planner form (lib/trip-agents/wizard.ts,
-- routeConditions): { date, forecast_available, note, warnings[], safety }. NULL for routes built
-- by hand or by the fallback planners. Shown on the trip page so the user sees which places were
-- left out because of the weather.
--
-- Apply manually (same as 0001–0023). Idempotent; safe to re-run.
-- Rollback:
--   ALTER TABLE router.routes DROP COLUMN IF EXISTS conditions;

ALTER TABLE router.routes ADD COLUMN IF NOT EXISTS conditions JSONB;
