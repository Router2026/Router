// The daily money cap (ai_spend_days, migration 0037). Every paid call first reserves the most it could
// cost, in one atomic UPDATE, and is refused when that would pass the cap; afterwards the reservation
// is swapped for the real cost. So the cap holds however many calls run at once.
//
// It fails closed: when the counter can't be read, no paid call is made.

import { rawDb } from "@/lib/db/raw-client";
import { notifyAdmins } from "@/lib/notifications/notification-service";
import { settingSql } from "./settings";

const TODAY = `(now() AT TIME ZONE 'Asia/Jerusalem')::date`;

/** The day's cap is reached (or can't be checked). Callers fall back to their no-model path. */
export class AiBudgetError extends Error {
  constructor(message = "daily AI budget reached") { super(message); this.name = "AiBudgetError"; }
}

/** Reserves `usd` of today's cap and returns the day it was taken from. Throws AiBudgetError when there isn't room. */
export async function reserveSpend(usd: number): Promise<string> {
  await rawDb.query(`INSERT INTO ai_spend_days (day) VALUES (${TODAY}) ON CONFLICT (day) DO NOTHING`);
  const { rows } = await rawDb.query<{ day: string; used: string; cap: string; warn_now: boolean }>(
    `UPDATE ai_spend_days d
     SET    reserved_usd = d.reserved_usd + $1
     WHERE  d.day = ${TODAY} AND d.spent_usd + d.reserved_usd + $1 <= ${settingSql("daily_cap_usd")}
     RETURNING d.day::text, d.spent_usd + d.reserved_usd AS used, ${settingSql("daily_cap_usd")} AS cap,
               (d.warned_at IS NULL AND d.spent_usd + d.reserved_usd >= ${settingSql("daily_cap_usd")} * ${settingSql("warn_percent")} / 100) AS warn_now`,
    [usd],
  );
  if (!rows.length) {
    await alertOnce("stopped_at", "תקציב ה-AI היומי נגמר. תכנוני ה-AI עצורים עד חצות, ושאר האתר עובד כרגיל.");
    throw new AiBudgetError();
  }
  if (rows[0].warn_now) {
    const { used, cap } = rows[0];
    await alertOnce("warned_at", `הוצאות ה-AI היום הגיעו ל-$${Number(used).toFixed(2)} מתוך תקרה של $${Number(cap).toFixed(2)}. מעבר לתקרה תכנוני ה-AI ייעצרו.`);
  }
  return rows[0].day;
}

/** Swaps a reservation for what the call really cost. Never throws: the reservation then stays, which only lowers the cap. */
export async function settleSpend(day: string, reservedUsd: number, actualUsd: number): Promise<void> {
  try {
    await rawDb.query(
      `UPDATE ai_spend_days SET reserved_usd = GREATEST(reserved_usd - $2, 0), spent_usd = spent_usd + $3 WHERE day = $1`,
      [day, reservedUsd, actualUsd],
    );
  } catch (err) {
    console.error("[ai-spend] settling failed; the reservation stays", err);
  }
}

/** Runs one small paid call (Explore's embedding or translation) inside the cap. Throws AiBudgetError past it. */
export async function withinBudget<T>(maxUsd: number, call: () => Promise<T>): Promise<T> {
  const day = await reserveSpend(maxUsd);
  try { return await call(); } finally { await settleSpend(day, maxUsd, maxUsd); }
}

/** Whether a new AI run may start. False when the cap is reached or can't be checked. */
export async function aiAvailable(): Promise<boolean> {
  try {
    const { rows } = await rawDb.query<{ open: boolean }>(
      `SELECT COALESCE((SELECT spent_usd + reserved_usd FROM ai_spend_days WHERE day = ${TODAY}), 0) < ${settingSql("daily_cap_usd")} AS open`,
    );
    // Seen as closed before any call was refused: tell the admins all the same.
    if (!rows[0]?.open) await alertOnce("stopped_at", "תקציב ה-AI היומי נגמר. תכנוני ה-AI עצורים עד חצות, ושאר האתר עובד כרגיל.");
    return rows[0]?.open === true;
  } catch (err) {
    console.error("[ai-spend] can't read the budget; AI stays off", err);
    return false;
  }
}

/** One notification per day for each kind, whichever request gets there first. */
async function alertOnce(column: "warned_at" | "stopped_at", text: string): Promise<void> {
  try {
    const { rows } = await rawDb.query(
      `UPDATE ai_spend_days SET ${column} = now() WHERE day = ${TODAY} AND ${column} IS NULL RETURNING day`,
    );
    if (!rows.length) return;
    console.warn(`[ai-spend] ${text}`);
    await notifyAdmins("ai_budget", text);
  } catch (err) {
    console.error("[ai-spend] alert failed", err);
  }
}
