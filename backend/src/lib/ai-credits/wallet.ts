// The credit wallet: a balance per user and every movement behind it (migration 0037).
// One statement moves the balance and writes the entry, so they can't disagree.

import type { PoolClient } from "pg";
import { rawDb } from "@/lib/db/raw-client";

export type CreditReason = "route_approved" | "report_verified" | "photos_approved" | "ai_plan" | "ai_plan_refund" | "admin";
export const CONTRIBUTION_REASONS: readonly CreditReason[] = ["route_approved", "report_verified", "photos_approved"];

export interface CreditEntry {
  id: number;
  amount: number;
  reason: CreditReason;
  ref: string | null;
  note: string | null;
  created_at: Date;
}

/** Adds (or, below zero, takes) credits. Returns the new balance. */
export async function moveCredits(
  userId: number, amount: number, reason: CreditReason,
  extra: { ref?: string; note?: string; adminId?: number } = {},
  client?: PoolClient,
): Promise<number> {
  const run = (sql: string, params: unknown[]) => (client ? client.query(sql, params) : rawDb.query(sql, params));
  const { rows } = await run(
    `WITH w AS (
       INSERT INTO credit_wallets (user_id, balance) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET balance = credit_wallets.balance + EXCLUDED.balance, updated_at = now()
       RETURNING balance
     ), e AS (
       INSERT INTO credit_entries (user_id, amount, reason, ref, note, admin_id) VALUES ($1, $2, $3, $4, $5, $6)
     )
     SELECT balance FROM w`,
    [userId, amount, reason, extra.ref ?? null, extra.note?.slice(0, 300) ?? null, extra.adminId ?? null],
  );
  return Number(rows[0]?.balance ?? 0);
}

/** Pays one credit for an AI plan. False when there is none; two requests can't spend the same credit. */
export async function spendCredit(userId: number, runId: string): Promise<boolean> {
  const { rows } = await rawDb.query(
    `WITH w AS (
       UPDATE credit_wallets SET balance = balance - 1, updated_at = now() WHERE user_id = $1 AND balance >= 1 RETURNING user_id
     )
     INSERT INTO credit_entries (user_id, amount, reason, ref) SELECT user_id, -1, 'ai_plan', $2 FROM w RETURNING id`,
    [userId, `run:${runId}`],
  );
  return rows.length > 0;
}

export async function getBalance(userId: number): Promise<number> {
  const { rows } = await rawDb.query<{ balance: number }>(`SELECT balance FROM credit_wallets WHERE user_id = $1`, [userId]);
  return rows[0]?.balance ?? 0;
}

export async function listEntries(userId: number, limit = 100): Promise<CreditEntry[]> {
  const { rows } = await rawDb.query<CreditEntry>(
    `SELECT id::int AS id, amount, reason, ref, note, created_at FROM credit_entries WHERE user_id = $1 ORDER BY id DESC LIMIT $2`,
    [userId, limit],
  );
  return rows;
}
