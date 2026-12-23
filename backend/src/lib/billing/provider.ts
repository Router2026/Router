// The payment provider behind one interface, so choosing one (Cardcom, PayPlus, Grow, Stripe…)
// means writing one adapter here and a webhook route, with no change to the rest of the app.
// None is chosen yet (OWNER DECISION), so getPaymentProvider() returns null.
import type { Plan } from "./plans";

export interface CheckoutSession { url: string }

/** What a verified provider webhook tells us, mapped to our own terms. */
export interface SubscriptionEvent {
  provider: string;
  providerCustomerId?: string;
  providerSubscriptionId: string;
  userId: number;
  plan: Plan;
  status: "active" | "past_due" | "canceled" | "expired";
  currentPeriodEnd: Date | null;
}

export interface PaymentProvider {
  readonly name: string;
  createCheckout(input: { userId: number; email: string | null; plan: Plan; returnUrl: string }): Promise<CheckoutSession>;
  /** Verifies the signature and parses the body; null when the event is not about a subscription. */
  parseWebhook(rawBody: string, headers: Headers): Promise<SubscriptionEvent | null>;
}

export function getPaymentProvider(): PaymentProvider | null {
  return null;
}
