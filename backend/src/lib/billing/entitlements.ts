// Who may use what. While PAYMENTS_ENABLED is not "true" (the default), everyone may use
// everything and the database is not read. Call canUse() on the server before a paid feature;
// the app's hook (frontend useEntitlements) only decides what to show, never what is allowed.
import { rawDb } from "@/lib/db/raw-client";
import { PAID_FEATURES, isPlan, type Feature, type Plan } from "./plans";
import { getPaymentProvider, type SubscriptionEvent } from "./provider";

export const paymentsEnabled = () => process.env.PAYMENTS_ENABLED === "true";

/** The plan in force now: a 'pro' whose period ended counts as 'free'. */
export async function getUserPlan(userId: number): Promise<Plan> {
  const { rows } = await rawDb.query<{ plan: string; plan_expires_at: Date | null }>(
    `SELECT plan, plan_expires_at FROM users WHERE id = $1`, [userId]);
  const row = rows[0];
  if (!row || !isPlan(row.plan)) return "free";
  if (row.plan_expires_at && new Date(row.plan_expires_at).getTime() <= Date.now()) return "free";
  return row.plan;
}

export async function canUse(userId: number | null, feature: Feature): Promise<boolean> {
  if (!paymentsEnabled() || !PAID_FEATURES.includes(feature)) return true;
  if (userId == null) return false;
  return (await getUserPlan(userId)) === "pro";
}

export interface BillingStatus {
  payments_enabled: boolean;
  checkout_available: boolean;
  plan: Plan;
  paid_features: Feature[];
}

export async function getBillingStatus(userId: number): Promise<BillingStatus> {
  const enabled = paymentsEnabled();
  return {
    payments_enabled: enabled,
    checkout_available: enabled && getPaymentProvider() !== null,
    plan: enabled ? await getUserPlan(userId) : "free",
    paid_features: enabled ? [...PAID_FEATURES] : [],
  };
}

/**
 * Applies a verified webhook event: upserts the subscription and sets the user's plan.
 * For the future webhook route; one transaction so the two never disagree.
 */
export async function applySubscriptionEvent(e: SubscriptionEvent): Promise<void> {
  const client = await rawDb.getClient();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO subscriptions (user_id, provider, provider_customer_id, provider_subscription_id, plan, status, current_period_end)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (provider, provider_subscription_id) DO UPDATE
         SET plan = EXCLUDED.plan, status = EXCLUDED.status,
             current_period_end = EXCLUDED.current_period_end, updated_at = now()`,
      [e.userId, e.provider, e.providerCustomerId ?? null, e.providerSubscriptionId, e.plan, e.status, e.currentPeriodEnd]);
    const active = e.status === "active" || e.status === "past_due";
    await client.query(`UPDATE users SET plan = $2, plan_expires_at = $3 WHERE id = $1`,
      [e.userId, active ? e.plan : "free", active ? e.currentPeriodEnd : null]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
