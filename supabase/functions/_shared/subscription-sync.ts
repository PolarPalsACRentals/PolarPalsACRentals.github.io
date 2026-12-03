import type Stripe from "npm:stripe@16.12.0";
import { getAdminClient, requiredEnv } from "./supabase.ts";

export type BillingProfile = {
  id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
};

export function selectSubscription(subscriptions: Stripe.Subscription[], profile: BillingProfile, priceId: string) {
  const candidates = subscriptions.filter((subscription) => {
    const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
    if (customerId !== profile.stripe_customer_id) throw new Error("Subscription customer mismatch.");
    const owner = subscription.metadata?.supabase_user_id;
    if (owner && owner !== profile.id) return false;
    return owner === profile.id || subscription.id === profile.stripe_subscription_id ||
      subscription.items.data.some((item) => item.price.id === priceId);
  });
  const ongoing = candidates.filter((subscription) => !["canceled", "incomplete_expired"].includes(subscription.status));
  if (ongoing.length > 1) throw new Error("Multiple rental subscriptions found. Review this customer in Stripe before syncing.");
  return ongoing[0] || candidates.sort((a, b) => b.created - a.created)[0] || null;
}

// Reads Stripe and updates only the website's billing snapshot. Never changes charges or service status.
export async function syncCustomerSubscription(
  stripe: Stripe,
  supabase: ReturnType<typeof getAdminClient>,
  profile: BillingProfile
) {
  if (!profile.stripe_customer_id) throw new Error("This account has no linked Stripe customer. Check its Stripe customer mapping first.");
  const subscriptions: Stripe.Subscription[] = [];
  for await (const subscription of stripe.subscriptions.list({ customer: profile.stripe_customer_id, status: "all", limit: 100 })) {
    subscriptions.push(subscription);
  }
  const subscription = selectSubscription(subscriptions, profile, requiredEnv("STRIPE_PRICE_ID"));
  if (!subscription && profile.stripe_subscription_id) {
    throw new Error("The saved subscription could not be matched in Stripe. Check the customer mapping and Stripe mode.");
  }
  const snapshot = {
    stripe_subscription_id: subscription?.id || null,
    subscription_status: subscription?.status || "not_started",
    current_period_end: subscription?.current_period_end
      ? new Date(subscription.current_period_end * 1000).toISOString() : null,
    ...(subscription ? { unit_quantity: subscription.items.data.reduce((sum, item) => sum + (item.quantity || 0), 0) || 1 } : {})
  };
  const { data, error } = await supabase.from("customer_profiles").update(snapshot)
    .eq("id", profile.id).eq("stripe_customer_id", profile.stripe_customer_id).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Customer changed or was removed while syncing. Please refresh and try again.");
  return snapshot;
}
