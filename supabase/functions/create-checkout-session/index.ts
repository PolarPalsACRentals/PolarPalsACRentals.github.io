import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, getAuthenticatedUser, normalizeSiteUrl, requiredEnv } from "../_shared/supabase.ts";
import { getStripe } from "../_shared/stripe.ts";

type ProfileRow = {
  email?: string | null;
  full_name?: string | null;
  phone?: string | null;
  date_of_birth?: string | null;
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  region?: string | null;
  postal_code?: string | null;
  unit_quantity?: number | null;
  id_document_path?: string | null;
  install_notes?: string | null;
  stripe_customer_id?: string | null;
  stripe_subscription_id?: string | null;
};

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(value: unknown) {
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

function field(incoming: Record<string, unknown>, existing: ProfileRow | null, key: keyof ProfileRow) {
  return text(incoming[key]) || text(existing?.[key]);
}

function requireField(value: string | null, label: string) {
  if (!value) throw new Error(`Missing ${label}.`);
  return value;
}

async function verifyIdentityUpload(supabase: ReturnType<typeof getAdminClient>, userId: string, path: string) {
  const prefix = `${userId}/`;
  if (!path.startsWith(prefix)) {
    throw new Error("Identification upload must belong to the signed-in customer.");
  }

  const fileName = path.slice(prefix.length);
  const { data, error } = await supabase.storage
    .from("identity-documents")
    .list(userId, { limit: 1, search: fileName });

  if (error) throw error;
  if (!data?.some((file) => file.name === fileName)) {
    throw new Error("Upload your identification document again before checkout.");
  }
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
    const incoming = ((body.profile || {}) as Record<string, unknown>) || {};

    const { data: existing, error: profileError } = await supabase
      .from("customer_profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) throw profileError;

    const quantity = quantityFrom(body.quantity || incoming.unit_quantity || existing?.unit_quantity);
    const idDocumentPath =
      nullableText(incoming.id_document_path) || nullableText(existing?.id_document_path);

    if (!idDocumentPath || !idDocumentPath.startsWith(`${user.id}/`)) {
      throw new Error("A private identification upload is required before checkout.");
    }

    const profile = {
      email: requireField(user.email || field(incoming, existing, "email"), "email"),
      full_name: requireField(field(incoming, existing, "full_name"), "full name"),
      phone: requireField(field(incoming, existing, "phone"), "phone number"),
      date_of_birth: requireField(field(incoming, existing, "date_of_birth"), "date of birth"),
      address_line1: requireField(field(incoming, existing, "address_line1"), "street address"),
      address_line2: nullableText(incoming.address_line2) || nullableText(existing?.address_line2),
      city: requireField(field(incoming, existing, "city"), "city"),
      region: requireField(field(incoming, existing, "region").toUpperCase(), "state"),
      postal_code: requireField(field(incoming, existing, "postal_code"), "ZIP code"),
      install_notes: nullableText(incoming.install_notes) || nullableText(existing?.install_notes),
      unit_quantity: quantity,
      id_document_path: idDocumentPath
    };

    await verifyIdentityUpload(supabase, user.id, idDocumentPath);

    const priceId = requiredEnv("STRIPE_PRICE_ID");
    const siteUrl = normalizeSiteUrl(req);
    let stripeCustomerId = existing?.stripe_customer_id || null;

    if (stripeCustomerId) {
      await stripe.customers.update(stripeCustomerId, {
        email: profile.email,
        name: profile.full_name,
        phone: profile.phone,
        address: {
          line1: profile.address_line1,
          line2: profile.address_line2 || undefined,
          city: profile.city,
          state: profile.region,
          postal_code: profile.postal_code,
          country: "US"
        },
        metadata: {
          supabase_user_id: user.id
        }
      });
    } else {
      const customer = await stripe.customers.create({
        email: profile.email,
        name: profile.full_name,
        phone: profile.phone,
        address: {
          line1: profile.address_line1,
          line2: profile.address_line2 || undefined,
          city: profile.city,
          state: profile.region,
          postal_code: profile.postal_code,
          country: "US"
        },
        metadata: {
          supabase_user_id: user.id
        }
      });
      stripeCustomerId = customer.id;
    }

    const { error: upsertError } = await supabase.from("customer_profiles").upsert(
      {
        id: user.id,
        email: profile.email,
        full_name: profile.full_name,
        phone: profile.phone,
        date_of_birth: profile.date_of_birth,
        address_line1: profile.address_line1,
        address_line2: profile.address_line2,
        city: profile.city,
        region: profile.region,
        postal_code: profile.postal_code,
        unit_quantity: quantity,
        id_document_path: idDocumentPath,
        install_notes: profile.install_notes,
        stripe_customer_id: stripeCustomerId
      },
      { onConflict: "id" }
    );

    if (upsertError) throw upsertError;

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: stripeCustomerId,
      line_items: [
        {
          price: priceId,
          quantity
        }
      ],
      billing_address_collection: "required",
      phone_number_collection: {
        enabled: true
      },
      allow_promotion_codes: true,
      success_url: `${siteUrl}/?checkout=success#dashboard`,
      cancel_url: `${siteUrl}/?checkout=cancelled#apply`,
      customer_update: {
        address: "auto",
        name: "auto"
      },
      metadata: {
        supabase_user_id: user.id,
        unit_quantity: String(quantity),
        id_document_path: idDocumentPath
      },
      subscription_data: {
        metadata: {
          supabase_user_id: user.id,
          unit_quantity: String(quantity)
        }
      }
    });

    return jsonResponse({ url: session.url, sessionId: session.id });
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Unable to create checkout session.");
  }
});
