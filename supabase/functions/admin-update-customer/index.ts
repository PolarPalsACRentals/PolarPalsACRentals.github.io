import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import Stripe from "npm:stripe@16.12.0";
import { corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, getAuthenticatedUser, requiredEnv } from "../_shared/supabase.ts";
import { getStripe } from "../_shared/stripe.ts";

type CustomerProfile = {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  date_of_birth: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  unit_quantity: number | null;
  install_notes: string | null;
  service_status: string | null;
  admin_notes: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string | null;
};

const serviceStatuses = new Set([
  "lead",
  "active",
  "install_scheduled",
  "installed",
  "cancellation_requested",
  "service_ending",
  "ended",
  "paused",
  "issue"
]);

const terminalSubscriptionStatuses = new Set(["canceled", "unpaid", "incomplete_expired"]);

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(value: unknown) {
  const clean = text(value);
  return clean ? clean : null;
}

function requiredText(value: unknown, label: string) {
  const clean = text(value);
  if (!clean) throw new Error(`Missing ${label}.`);
  return clean;
}

function nullableDate(value: unknown) {
  const clean = text(value);
  return clean ? clean : null;
}

function quantityFrom(value: unknown) {
  const quantity = Number.parseInt(String(value || "1"), 10);
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 8) {
    throw new Error("A/C quantity must be between 1 and 8.");
  }
  return quantity;
}

function serviceStatusFrom(value: unknown) {
  const status = text(value) || "lead";
  if (!serviceStatuses.has(status)) {
    throw new Error("Invalid service status.");
  }
  return status;
}

function customerIdFrom(customer: string | Stripe.Customer | Stripe.DeletedCustomer | null) {
  return typeof customer === "string" ? customer : customer?.id || "";
}

function subscriptionQuantity(subscription: Stripe.Subscription) {
  return subscription.items.data.reduce((total, item) => total + (item.quantity || 0), 0) || 1;
}

function addressChanged(existing: CustomerProfile, incoming: Record<string, unknown>) {
  return (
    text(existing.address_line1) !== text(incoming.address_line1) ||
    text(existing.address_line2) !== text(incoming.address_line2) ||
    text(existing.city) !== text(incoming.city) ||
    text(existing.region).toUpperCase() !== text(incoming.region).toUpperCase() ||
    text(existing.postal_code) !== text(incoming.postal_code)
  );
}

async function requireAdmin(
  supabase: ReturnType<typeof getAdminClient>,
  userId: string
) {
  const { data, error } = await supabase
    .from("admin_users")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("Admin access required.");
}

async function updateStripeCustomer(
  stripe: Stripe,
  stripeCustomerId: string,
  profile: Record<string, string | number | null>
) {
  await stripe.customers.update(stripeCustomerId, {
    email: String(profile.email || ""),
    name: String(profile.full_name || ""),
    phone: String(profile.phone || ""),
    address: {
      line1: String(profile.address_line1 || ""),
      line2: profile.address_line2 ? String(profile.address_line2) : undefined,
      city: String(profile.city || ""),
      state: String(profile.region || ""),
      postal_code: String(profile.postal_code || ""),
      country: "US"
    }
  });
}

async function updateStripeSubscriptionQuantity(
  stripe: Stripe,
  profile: CustomerProfile,
  quantity: number
) {
  if (!profile.stripe_subscription_id) return {};

  const subscription = await stripe.subscriptions.retrieve(profile.stripe_subscription_id, {
    expand: ["items.data.price"]
  });

  if (terminalSubscriptionStatuses.has(subscription.status)) {
    return {
      subscription_status: subscription.status,
      current_period_end: subscription.current_period_end
        ? new Date(subscription.current_period_end * 1000).toISOString()
        : null
    };
  }

  if (profile.stripe_customer_id && customerIdFrom(subscription.customer) !== profile.stripe_customer_id) {
    throw new Error("Subscription does not match this customer.");
  }

  if (subscriptionQuantity(subscription) !== quantity) {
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
  }

  const refreshed = await stripe.subscriptions.retrieve(profile.stripe_subscription_id);
  return {
    subscription_status: refreshed.status,
    current_period_end: refreshed.current_period_end
      ? new Date(refreshed.current_period_end * 1000).toISOString()
      : null
  };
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
    const user = await getAuthenticatedUser(req, supabase);
    await requireAdmin(supabase, user.id);

    const body = await req.json().catch(() => ({}));
    const customerId = requiredText(body.customerId, "customer ID");

    const { data: existing, error: profileError } = await supabase
      .from("customer_profiles")
      .select("*")
      .eq("id", customerId)
      .maybeSingle();

    if (profileError) throw profileError;
    if (!existing) throw new Error("Customer profile not found.");

    const profile = existing as CustomerProfile;
    const quantity = quantityFrom(body.unit_quantity ?? profile.unit_quantity);
    const status = serviceStatusFrom(body.service_status ?? profile.service_status);
    const shouldClearGeocode = addressChanged(profile, body);
    const stripe = profile.stripe_customer_id || profile.stripe_subscription_id ? getStripe() : null;

    const updatePayload: Record<string, unknown> = {
      email: requiredText(body.email ?? profile.email, "email"),
      full_name: requiredText(body.full_name ?? profile.full_name, "full name"),
      phone: requiredText(body.phone ?? profile.phone, "phone number"),
      date_of_birth: nullableDate(body.date_of_birth ?? profile.date_of_birth),
      address_line1: requiredText(body.address_line1 ?? profile.address_line1, "street address"),
      address_line2: nullableText(body.address_line2 ?? profile.address_line2),
      city: requiredText(body.city ?? profile.city, "city"),
      region: requiredText(body.region ?? profile.region, "state").toUpperCase(),
      postal_code: requiredText(body.postal_code ?? profile.postal_code, "ZIP code"),
      unit_quantity: quantity,
      install_notes: nullableText(body.install_notes ?? profile.install_notes),
      service_status: status,
      admin_notes: nullableText(body.admin_notes)
    };

    if (stripe && profile.stripe_customer_id) {
      await updateStripeCustomer(stripe, profile.stripe_customer_id, updatePayload as Record<string, string | number | null>);
    }

    if (stripe && profile.stripe_subscription_id) {
      Object.assign(updatePayload, await updateStripeSubscriptionQuantity(stripe, profile, quantity));
    }

    if (shouldClearGeocode) {
      Object.assign(updatePayload, {
        latitude: null,
        longitude: null,
        geocoded_at: null,
        geocode_precision: null,
        geocode_match_label: null
      });
    }

    const { data: updated, error: updateError } = await supabase
      .from("customer_profiles")
      .update(updatePayload)
      .eq("id", customerId)
      .select()
      .single();

    if (updateError) throw updateError;

    return jsonResponse({
      customer: updated,
      stripeSynced: Boolean(stripe)
    });
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Unable to update customer.");
  }
});
