import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, getAuthenticatedUser } from "../_shared/supabase.ts";

type CustomerProfile = {
  id: string;
  full_name: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function addressFor(profile: CustomerProfile) {
  return [
    profile.address_line1,
    profile.address_line2,
    profile.city,
    profile.region,
    profile.postal_code,
    "USA"
  ]
    .filter(Boolean)
    .join(", ");
}

function limitFrom(value: unknown) {
  const parsed = Number.parseInt(String(value || "10"), 10);
  if (!Number.isFinite(parsed)) return 10;
  return Math.min(Math.max(parsed, 1), 10);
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
    const body = await req.json().catch(() => ({}));
    const limit = limitFrom(body.limit);

    const { data: adminUser, error: adminError } = await supabase
      .from("admin_users")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();

    if (adminError) throw adminError;
    if (!adminUser) {
      return errorResponse("Admin access required.", 403);
    }

    const { data: customers, error } = await supabase
      .from("customer_profiles")
      .select("id, full_name, address_line1, address_line2, city, region, postal_code")
      .is("latitude", null)
      .not("address_line1", "eq", "")
      .limit(limit);

    if (error) throw error;

    const email = Deno.env.get("GEOCODER_EMAIL") || "";
    const userAgent =
      Deno.env.get("GEOCODER_USER_AGENT") ||
      "PolarPalsACRentals/1.0 (admin geocoding; https://polarpalsacrentals.github.io)";

    const results: Array<Record<string, unknown>> = [];

    for (let index = 0; index < (customers || []).length; index += 1) {
      const customer = customers[index] as CustomerProfile;
      const address = addressFor(customer);
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("limit", "1");
      url.searchParams.set("countrycodes", "us");
      url.searchParams.set("q", address);
      if (email) url.searchParams.set("email", email);

      const response = await fetch(url, {
        headers: {
          "User-Agent": userAgent,
          "Accept": "application/json"
        }
      });

      if (!response.ok) {
        results.push({
          id: customer.id,
          name: customer.full_name,
          status: "failed",
          error: `Geocoder returned ${response.status}`
        });
      } else {
        const data = await response.json();
        const first = Array.isArray(data) ? data[0] : null;

        if (!first?.lat || !first?.lon) {
          results.push({
            id: customer.id,
            name: customer.full_name,
            status: "not_found"
          });
        } else {
          const latitude = Number.parseFloat(first.lat);
          const longitude = Number.parseFloat(first.lon);

          const { error: updateError } = await supabase
            .from("customer_profiles")
            .update({
              latitude,
              longitude,
              geocoded_at: new Date().toISOString()
            })
            .eq("id", customer.id);

          if (updateError) throw updateError;

          results.push({
            id: customer.id,
            name: customer.full_name,
            status: "updated",
            latitude,
            longitude
          });
        }
      }

      if (index < (customers || []).length - 1) {
        await sleep(1100);
      }
    }

    return jsonResponse({
      checked: customers?.length || 0,
      updated: results.filter((result) => result.status === "updated").length,
      results
    });
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Unable to geocode customers.");
  }
});
