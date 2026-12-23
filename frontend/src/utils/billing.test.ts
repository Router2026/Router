import { describe, it, expect } from 'vitest';
import { canUse, FREE_STATUS, type BillingStatus } from './billing';

describe('canUse', () => {
  it('allows everything while payments are off', () => {
    expect(canUse(FREE_STATUS, 'ai_planner')).toBe(true);
    expect(canUse({ ...FREE_STATUS, paid_features: ['ai_planner'] }, 'ai_planner')).toBe(true);
  });
  it('locks only paid features for the free plan once payments are on', () => {
    const on: BillingStatus = { payments_enabled: true, checkout_available: true, plan: 'free', paid_features: ['ai_planner'] };
    expect(canUse(on, 'ai_planner')).toBe(false);
    expect(canUse(on, 'group_plans')).toBe(true);
    expect(canUse({ ...on, plan: 'pro' }, 'ai_planner')).toBe(true);
  });
});
