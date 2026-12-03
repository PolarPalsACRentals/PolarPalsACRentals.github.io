import type Stripe from "npm:stripe@16.12.0";
import { type BillingProfile, selectSubscription } from "./subscription-sync.ts";
import { getAdminClient, requiredEnv } from "./supabase.ts";

export async function cancelService(
  stripe: Stripe, supabase: ReturnType<typeof getAdminClient>, profile: BillingProfile,
  adminId: string, expectedSubscriptionId: string, reason: string | null
) {
  if (!profile.stripe_customer_id || !profile.stripe_subscription_id) {
    throw new Error("Sync this customer's Stripe subscription before cancelling service.");
  }
  const subscriptions: Stripe.Subscription[] = [];
  for await (const subscription of stripe.subscriptions.list({
    customer: profile.stripe_customer_id, status: "all", limit: 100
  })) subscriptions.push(subscription);
  const subscription = selectSubscription(subscriptions, profile, requiredEnv("STRIPE_PRICE_ID"));
  if (!subscription || subscription.id !== expectedSubscriptionId || subscription.id !== profile.stripe_subscription_id) {
    throw new Error("The Stripe subscription has changed. Sync from Stripe, then review and retry.");
  }
  if (subscription.status === "incomplete_expired") throw new Error("This subscription expired without starting.");
  // Canceled subscriptions are safe to retry after a database/network failure.
  const cancelled = subscription.status === "canceled" ? subscription : await stripe.subscriptions.cancel(
    subscription.id, { invoice_now: false, prorate: false }
  );
  if (cancelled.status !== "canceled") throw new Error("Stripe did not confirm cancellation. Refresh and retry.");
  const endedAt = new Date((cancelled.ended_at || cancelled.canceled_at || Math.floor(Date.now() / 1000)) * 1000).toISOString();
  const { error } = await supabase.rpc("finalize_service_cancellation", {
    p_user_id: profile.id, p_subscription_id: subscription.id, p_customer_id: profile.stripe_customer_id,
    p_admin_id: adminId, p_reason: reason, p_ended_at: endedAt
  });
  if (error) {
    console.error("Cancellation confirmed by Stripe; database finalization failed", error);
    throw new Error("Stripe billing has stopped, but the customer record could not be finalized. Retry Cancel service to finish saving the history.");
  }
  return { subscription_status: "canceled", ended_at: endedAt };
}
