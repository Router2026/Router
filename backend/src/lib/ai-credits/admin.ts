// What the admin's AI page shows. Costs are estimates: tokens as reported by the API, times the list
// price of the model (pricing.ts). Explore's embeddings are in the day's total but aren't runs.

import { rawDb } from "@/lib/db/raw-client";
import { PLAN_KINDS } from "./plans";
import { getAiSettings, type AiSettings } from "./settings";

const LOCAL_DAY = `(r.created_at AT TIME ZONE 'Asia/Jerusalem')::date`;
const TODAY = `(now() AT TIME ZONE 'Asia/Jerusalem')::date`;

export interface AiUsage {
  settings: AiSettings;
  today: { spent_usd: number; reserved_usd: number; warned: boolean; stopped: boolean };
  /** The last 30 days, newest first. */
  days: { day: string; spent_usd: number; plans: number; failed: number }[];
  months: { month: string; spent_usd: number; plans: number }[];
  /** This month: what one AI plan that worked cost on average. null before the first one. */
  avg_plan_usd: number | null;
  kinds: { kind: string; runs: number; cost_usd: number; avg_usd: number }[];
  heavy_users: { id: number; name: string; email: string; plans: number; runs: number; cost_usd: number; balance: number }[];
  recent: { id: string; user_id: number | null; name: string | null; kind: string; status: string; paid_with: string; model: string | null; input_tokens: number; output_tokens: number; cost_usd: number; created_at: string }[];
  /** What people asked the planner for in words, what came out, and what they then fixed (planner_events). */
  planner: { conversation_id: string; name: string | null; kind: string; data: Record<string, unknown>; created_at: string }[];
  /** Accounts that look like one person: the same mailbox, or a device both used. */
  duplicates: { reason: "email" | "device"; users: { id: number; name: string; email: string }[] }[];
}

const n = (v: unknown) => Number(v ?? 0);

export async function getAiUsage(): Promise<AiUsage> {
  const kinds = [...PLAN_KINDS];
  const [settings, today, days, months, avg, byKind, heavy, recent, sameEmail, sameDevice, planner] = await Promise.all([
    getAiSettings(),
    rawDb.query(`SELECT spent_usd, reserved_usd, warned_at IS NOT NULL AS warned, stopped_at IS NOT NULL AS stopped FROM ai_spend_days WHERE day = ${TODAY}`),
    rawDb.query(
      `SELECT d.day::text AS day, COALESCE(s.spent_usd, 0) AS spent_usd,
              (SELECT COUNT(*) FROM ai_runs r WHERE ${LOCAL_DAY} = d.day AND r.kind = ANY($1) AND r.status = 'ok') AS plans,
              (SELECT COUNT(*) FROM ai_runs r WHERE ${LOCAL_DAY} = d.day AND r.kind = ANY($1) AND r.status = 'failed') AS failed
       FROM (SELECT ${TODAY} - i AS day FROM generate_series(0, 29) i) d LEFT JOIN ai_spend_days s ON s.day = d.day ORDER BY d.day DESC`, [kinds]),
    rawDb.query(
      `SELECT to_char(m.month, 'YYYY-MM') AS month, m.spent_usd,
              (SELECT COUNT(*) FROM ai_runs r WHERE date_trunc('month', ${LOCAL_DAY}::timestamp) = m.month AND r.kind = ANY($1) AND r.status = 'ok') AS plans
       FROM (SELECT date_trunc('month', day::timestamp) AS month, SUM(spent_usd) AS spent_usd FROM ai_spend_days GROUP BY 1) m
       ORDER BY m.month DESC LIMIT 12`, [kinds]),
    rawDb.query(`SELECT AVG(cost_usd) AS avg FROM ai_runs r WHERE r.kind = ANY($1) AND r.status = 'ok' AND ${LOCAL_DAY} >= date_trunc('month', ${TODAY}::timestamp)`, [kinds]),
    rawDb.query(`SELECT kind, COUNT(*) AS runs, SUM(cost_usd) AS cost_usd, AVG(cost_usd) AS avg_usd FROM ai_runs r WHERE ${LOCAL_DAY} >= date_trunc('month', ${TODAY}::timestamp) GROUP BY kind ORDER BY 3 DESC`),
    rawDb.query(
      `SELECT u.id, COALESCE(u.full_name, u.username) AS name, u.email, COALESCE(w.balance, 0) AS balance,
              COUNT(*) FILTER (WHERE r.kind = ANY($1) AND r.status = 'ok') AS plans, COUNT(*) AS runs, SUM(r.cost_usd) AS cost_usd
       FROM ai_runs r JOIN users u ON u.id = r.user_id LEFT JOIN credit_wallets w ON w.user_id = u.id
       WHERE ${LOCAL_DAY} >= date_trunc('month', ${TODAY}::timestamp) GROUP BY u.id, w.balance ORDER BY cost_usd DESC, runs DESC LIMIT 20`, [kinds]),
    rawDb.query(
      `SELECT r.id::text AS id, r.user_id, COALESCE(u.full_name, u.username) AS name, r.kind, r.status, r.paid_with, r.model,
              r.input_tokens, r.output_tokens, r.cost_usd, r.created_at
       FROM ai_runs r LEFT JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 50`),
    rawDb.query(
      `SELECT json_agg(json_build_object('id', id, 'name', COALESCE(full_name, username), 'email', email) ORDER BY id) AS users
       FROM users GROUP BY email_identity(email) HAVING COUNT(*) > 1 LIMIT 50`),
    rawDb.query(
      `SELECT users FROM (
         SELECT json_agg(json_build_object('id', u.id, 'name', COALESCE(u.full_name, u.username), 'email', u.email) ORDER BY u.id) AS users, MAX(d.last_seen) AS seen
         FROM account_devices d JOIN users u ON u.id = d.user_id GROUP BY d.device_hash HAVING COUNT(*) > 1
       ) x ORDER BY seen DESC LIMIT 50`),
    // Before migration 0039 there is no such table, and the page still works.
    rawDb.query(
      `SELECT e.conversation_id::text AS conversation_id, COALESCE(u.full_name, u.username) AS name, e.kind, e.data, e.created_at
       FROM planner_events e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.created_at DESC LIMIT 60`).catch(() => ({ rows: [] })),
  ]);
  const t = today.rows[0];
  const pairs = [...sameEmail.rows.map((r) => ({ reason: "email" as const, users: r.users })), ...sameDevice.rows.map((r) => ({ reason: "device" as const, users: r.users }))];
  return {
    settings,
    today: { spent_usd: n(t?.spent_usd), reserved_usd: n(t?.reserved_usd), warned: t?.warned === true, stopped: t?.stopped === true },
    days: days.rows.map((r) => ({ day: r.day as string, spent_usd: n(r.spent_usd), plans: n(r.plans), failed: n(r.failed) })),
    months: months.rows.map((r) => ({ month: r.month as string, spent_usd: n(r.spent_usd), plans: n(r.plans) })),
    avg_plan_usd: avg.rows[0]?.avg == null ? null : n(avg.rows[0].avg),
    kinds: byKind.rows.map((r) => ({ kind: r.kind as string, runs: n(r.runs), cost_usd: n(r.cost_usd), avg_usd: n(r.avg_usd) })),
    heavy_users: heavy.rows.map((r) => ({ id: r.id, name: r.name, email: r.email, plans: n(r.plans), runs: n(r.runs), cost_usd: n(r.cost_usd), balance: n(r.balance) })) as AiUsage["heavy_users"],
    recent: recent.rows.map((r) => ({ ...r, cost_usd: n(r.cost_usd) })) as unknown as AiUsage["recent"],
    planner: planner.rows as unknown as AiUsage["planner"],
    duplicates: pairs as AiUsage["duplicates"],
  };
}
