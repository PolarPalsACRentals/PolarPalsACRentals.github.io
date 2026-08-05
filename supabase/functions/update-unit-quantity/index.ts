import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, getAuthenticatedUser, requiredEnv } from "../_shared/supabase.ts";
import { getStripe } from "../_shared/stripe.ts";

function quantityFrom(value: unknown) {
  const quantity = Number.parseInt(String(value || "1"), 10);
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 8) {
    throw new Error("A/C quantity must be between 1 and 8.");
  }
  return quantity;
}

function customerIdFrom(subscriptionCustomer: string | { id: string } | null) {
  return typeof subscriptionCustomer === "string" ? subscriptionCustomer : subscriptionCustomer?.id || "";
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return errorResponse("Method not allowed.", 405);
  }

  try {
    const supabase = getAdminClient();
    const stripe = getStripe();
    const user = await getAuthenticatedUser(req, supabase);
    const body = await req.json().catch(() => ({}));
    const quantity = quantityFrom(body.quantity);

    const { data: profile, error } = await supabase
      .from("customer_profiles")
      .select("stripe_customer_id, stripe_subscription_id")
      .eq("id", user.id)
      .maybeSingle();

    if (error) throw error;
    if (!profile?.stripe_customer_id || !profile?.stripe_subscription_id) {
      throw new Error("An active subscription is required before changing A/C quantity.");
    }

    const subscription = await stripe.subscriptions.retrieve(profile.stripe_subscription_id, {
      expand: ["items.data.price"]
    });

    if (customerIdFrom(subscription.customer) !== profile.stripe_customer_id) {
      throw new Error("Subscription does not match this customer.");
    }

    const priceId = requiredEnv("STRIPE_PRICE_ID");
    const subscriptionItem =
      subscription.items.data.find((item) => item.price.id === priceId) || subscription.items.data[0];

    if (!subscriptionItem) {
      throw new Error("No subscription item found to update.");
    }

    const prorationBehavior =
      Deno.env.get("STRIPE_PRORATION_BEHAVIOR") || "create_prorations";

    await stripe.subscriptionItems.update(subscriptionItem.id, {
      quantity,
      proration_behavior: prorationBehavior as "always_invoice" | "create_prorations" | "none"
    });

    const refreshed = await stripe.subscriptions.retrieve(profile.stripe_subscription_id);
    const currentPeriodEnd = refreshed.current_period_end
      ? new Date(refreshed.current_period_end * 1000).toISOString()
      : null;

    const { error: updateError } = await supabase
      .from("customer_profiles")
      .update({
        unit_quantity: quantity,
        subscription_status: refreshed.status,
        current_period_end: currentPeriodEnd
      })
      .eq("id", user.id);

    if (updateError) throw updateError;

    return jsonResponse({
      quantity,
      status: refreshed.status,
      currentPeriodEnd
    });
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Unable to update A/C quantity.");
  }
});
