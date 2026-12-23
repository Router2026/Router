// What the signed-in user's plan allows. Guests and failed loads count as payments off, so a
// billing outage never locks anyone out while Router is free.
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { FREE_STATUS, canUse, type Feature } from '../utils/billing';

export const billingKeys = { me: () => ['billing', 'me'] as const };

export function useEntitlements() {
  const { user, isGuest } = useAuth();
  const signedIn = !!user && !isGuest;
  const { data } = useQuery({
    queryKey: billingKeys.me(),
    queryFn: api.billing.me,
    enabled: signedIn,
    staleTime: 10 * 60 * 1000,
  });
  const status = (signedIn && data) || FREE_STATUS;
  return { status, plan: status.plan, canUse: (feature: Feature) => canUse(status, feature) };
}
