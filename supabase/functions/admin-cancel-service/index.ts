import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, getAuthenticatedUser } from "../_shared/supabase.ts";
import { getStripe } from "../_shared/stripe.ts";
import { cancelService } from "../_shared/cancel-service.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return errorResponse("Method not allowed.", 405);
  try {
    const supabase = getAdminClient();
    const user = await getAuthenticatedUser(req, supabase);
    const { data: admin, error: adminError } = await supabase.from("admin_users").select("id").eq("id", user.id).maybeSingle();
    if (adminError) throw adminError;
    if (!admin) return errorResponse("Admin access required.", 403);
    const body = await req.json();
    if (typeof body.customerId !== "string" || typeof body.subscriptionId !== "string" || !body.subscriptionId) {
      return errorResponse("Customer and subscription IDs required.");
    }
    if (body.reason != null && (typeof body.reason !== "string" || body.reason.length > 5000)) {
      return errorResponse("Cancellation reason must be at most 5,000 characters.");
    }
    const { data: profile, error } = await supabase.from("customer_profiles")
      .select("id,stripe_customer_id,stripe_subscription_id").eq("id", body.customerId).maybeSingle();
    if (error) throw error;
    if (!profile) return errorResponse("Customer profile not found.", 404);
    return jsonResponse(await cancelService(getStripe(), supabase, profile, user.id, body.subscriptionId, body.reason?.trim() || null));
  } catch (error) {
    console.error("admin-cancel-service failed", error);
    return errorResponse(error instanceof Error ? error.message : "Unable to cancel service.");
  }
});
