// Plans and paid features. Router is free today (Dec 2026).
//
// OWNER DECISION: which features are paid and what they cost aren't decided. Until they are,
// PAID_FEATURES stays empty, so even with PAYMENTS_ENABLED=true every feature stays open.
// Keep in step with frontend/src/utils/billing.ts.

export const PLANS = ["free", "pro"] as const;
export type Plan = (typeof PLANS)[number];

/** Features that could become paid. Names only: none of them is locked yet. */
export const FEATURES = ["ai_planner", "group_plans", "offline_maps", "trip_export"] as const;
export type Feature = (typeof FEATURES)[number];

/** Features that need the 'pro' plan once payments are on. Empty: everything is free. */
export const PAID_FEATURES: readonly Feature[] = [];

export const isPlan = (v: unknown): v is Plan => typeof v === "string" && (PLANS as readonly string[]).includes(v);
