import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import Stripe from "npm:stripe@16.12.0";
import { errorResponse, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, requiredEnv } from "../_shared/supabase.ts";
import { getStripe } from "../_shared/stripe.ts";

function customerIdFrom(customer: string | Stripe.Customer | Stripe.DeletedCustomer | null) {
  return typeof customer === "string" ? customer : customer?.id || "";
}

function subscriptionIdFrom(subscription: string | Stripe.Subscription | null) {
  return typeof subscription === "string" ? subscription : subscription?.id || "";
}

function subscriptionQuantity(subscription: Stripe.Subscription) {
  return subscription.items.data.reduce((total, item) => total + (item.quantity || 0), 0) || 1;
}

async function syncSubscription(subscription: Stripe.Subscription) {
  const supabase = getAdminClient();
  const customerId = customerIdFrom(subscription.customer);
  let userId = subscription.metadata?.supabase_user_id || "";

  if (!userId && customerId) {
    const { data } = await supabase
      .from("customer_profiles")
      .select("id")
      .eq("stripe_customer_id", customerId)
      .maybeSingle();
    userId = data?.id || "";
  }

  if (!userId) return;

  await supabase
    .from("customer_profiles")
    .update({
      stripe_customer_id: customerId,
      stripe_subscription_id: subscription.id,
      subscription_status: subscription.status,
      unit_quantity: subscriptionQuantity(subscription),
      current_period_end: subscription.current_period_end
        ? new Date(subscription.current_period_end * 1000).toISOString()
        : null
    })
    .eq("id", userId);
}

async function syncCheckoutSession(session: Stripe.Checkout.Session) {
  const stripe = getStripe();
  const supabase = getAdminClient();
  const userId = session.metadata?.supabase_user_id || "";
  const customerId = customerIdFrom(session.customer);
  const subscriptionId = subscriptionIdFrom(session.subscription);

  if (subscriptionId) {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    await syncSubscription(subscription);
    return;
  }

  if (userId && customerId) {
    await supabase
      .from("customer_profiles")
      .update({
        stripe_customer_id: customerId
      })
      .eq("id", userId);
  }
}

serve(async (req) => {
  if (req.method !== "POST") {
    return errorResponse("Method not allowed.", 405);
  }

  const stripe = getStripe();
  const signature = req.headers.get("Stripe-Signature");
  const body = await req.text();

  if (!signature) {
    return errorResponse("Missing Stripe signature.", 400);
  }

  let event: Stripe.Event;

  try {
    const cryptoProvider = Stripe.createSubtleCryptoProvider();
    event = await stripe.webhooks.constructEventAsync(
      body,
      signature,
      requiredEnv("STRIPE_WEBHOOK_SECRET"),
      undefined,
      cryptoProvider
    );
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Invalid webhook signature.", 400);
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
        await syncCheckoutSession(event.data.object as Stripe.Checkout.Session);
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await syncSubscription(event.data.object as Stripe.Subscription);
        break;
      default:
        break;
    }

    return jsonResponse({ received: true });
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Webhook processing failed.", 500);
  }
});
