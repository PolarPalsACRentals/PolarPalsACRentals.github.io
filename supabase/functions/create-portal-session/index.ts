import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, getAuthenticatedUser, normalizeSiteUrl, requiredEnv } from "../_shared/supabase.ts";
import { getStripe } from "../_shared/stripe.ts";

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

    const { data: profile, error } = await supabase
      .from("customer_profiles")
      .select("stripe_customer_id")
      .eq("id", user.id)
      .maybeSingle();

    if (error) throw error;
    if (!profile?.stripe_customer_id) {
      throw new Error("Start a subscription before opening the billing portal.");
    }

    // Use a dedicated configuration, never the account default (which can allow cancellation).
    const configuration = await stripe.billingPortal.configurations.retrieve(
      requiredEnv("STRIPE_PORTAL_CONFIGURATION_ID")
    );
    if (!configuration.active || configuration.features.subscription_cancel.enabled ||
      configuration.features.subscription_update.enabled ||
      !configuration.features.payment_method_update.enabled ||
      !configuration.features.invoice_history.enabled) {
      throw new Error("Billing portal settings need attention. Please contact Polar Pals for billing help.");
    }

    const session = await stripe.billingPortal.sessions.create({
      configuration: configuration.id,
      customer: profile.stripe_customer_id,
      return_url: `${normalizeSiteUrl(req)}/#dashboard`
    });

    return jsonResponse({ url: session.url });
  } catch (error) {
    console.error("create-portal-session failed", error);
    return errorResponse(error instanceof Error ? error.message : "Unable to open billing portal.");
  }
});
