// Paid-plan groundwork, the app side of backend lib/billing. Router is free: payments are off and
// no feature is paid, so canUse() is true for everything. This only decides what to show; the
// server's canUse() decides what is allowed.

export type Plan = 'free' | 'pro';
export type Feature = 'ai_planner' | 'group_plans' | 'offline_maps' | 'trip_export';

export interface BillingStatus {
  payments_enabled: boolean;
  checkout_available: boolean;
  plan: Plan;
  paid_features: Feature[];
}

export const FREE_STATUS: BillingStatus = { payments_enabled: false, checkout_available: false, plan: 'free', paid_features: [] };

export function canUse(status: BillingStatus, feature: Feature): boolean {
  if (!status.payments_enabled || !status.paid_features.includes(feature)) return true;
  return status.plan === 'pro';
}
