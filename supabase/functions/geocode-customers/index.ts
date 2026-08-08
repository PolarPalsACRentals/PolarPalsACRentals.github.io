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

type GeocodePrecision = "address" | "street" | "city" | "postal" | "unknown";

type GeocodeCandidate = {
  label: string;
  precision: GeocodePrecision;
  apply: (url: URL) => void;
};

type NominatimResult = {
  lat?: string;
  lon?: string;
  display_name?: string;
  addresstype?: string;
  type?: string;
  address?: Record<string, string | undefined>;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const stateNames: Record<string, string> = {
  AL: "alabama",
  AK: "alaska",
  AZ: "arizona",
  AR: "arkansas",
  CA: "california",
  CO: "colorado",
  CT: "connecticut",
  DE: "delaware",
  DC: "district of columbia",
  FL: "florida",
  GA: "georgia",
  HI: "hawaii",
  ID: "idaho",
  IL: "illinois",
  IN: "indiana",
  IA: "iowa",
  KS: "kansas",
  KY: "kentucky",
  LA: "louisiana",
  ME: "maine",
  MD: "maryland",
  MA: "massachusetts",
  MI: "michigan",
  MN: "minnesota",
  MS: "mississippi",
  MO: "missouri",
  MT: "montana",
  NE: "nebraska",
  NV: "nevada",
  NH: "new hampshire",
  NJ: "new jersey",
  NM: "new mexico",
  NY: "new york",
  NC: "north carolina",
  ND: "north dakota",
  OH: "ohio",
  OK: "oklahoma",
  OR: "oregon",
  PA: "pennsylvania",
  RI: "rhode island",
  SC: "south carolina",
  SD: "south dakota",
  TN: "tennessee",
  TX: "texas",
  UT: "utah",
  VT: "vermont",
  VA: "virginia",
  WA: "washington",
  WV: "west virginia",
  WI: "wisconsin",
  WY: "wyoming"
};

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

function streetFor(profile: CustomerProfile) {
  return [profile.address_line1, profile.address_line2].filter(Boolean).join(" ");
}

function limitFrom(value: unknown) {
  const parsed = Number.parseInt(String(value || "10"), 10);
  if (!Number.isFinite(parsed)) return 10;
  return Math.min(Math.max(parsed, 1), 10);
}

function normalizeText(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeRegion(value: unknown) {
  const text = String(value || "").trim();
  const stateName = stateNames[text.toUpperCase()];
  return normalizeText(stateName || text);
}

function postalFive(value: unknown) {
  return String(value || "").match(/\d{5}/)?.[0] || "";
}

function setCommonSearchParams(url: URL, email: string) {
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "3");
  url.searchParams.set("countrycodes", "us");
  url.searchParams.set("viewbox", "-84.5,40,-75,36");
  if (email) url.searchParams.set("email", email);
}

function searchCandidates(profile: CustomerProfile): GeocodeCandidate[] {
  const fullAddress = addressFor(profile);
  const street = streetFor(profile);
  const cityRegionPostal = [profile.city, profile.region, profile.postal_code, "USA"]
    .filter(Boolean)
    .join(", ");

  return [
    street && {
      label: "structured address",
      precision: "address" as const,
      apply(url: URL) {
        url.searchParams.set("street", street);
        if (profile.city) url.searchParams.set("city", profile.city);
        if (profile.region) url.searchParams.set("state", profile.region);
        if (profile.postal_code) url.searchParams.set("postalcode", profile.postal_code);
        url.searchParams.set("country", "USA");
      }
    },
    fullAddress && {
      label: "full address",
      precision: "address" as const,
      apply(url: URL) {
        url.searchParams.set("q", fullAddress);
      }
    },
    (profile.city || profile.region || profile.postal_code) && {
      label: "city/postal fallback",
      precision: "city" as const,
      apply(url: URL) {
        if (profile.city) url.searchParams.set("city", profile.city);
        if (profile.region) url.searchParams.set("state", profile.region);
        if (profile.postal_code) url.searchParams.set("postalcode", profile.postal_code);
        url.searchParams.set("country", "USA");
      }
    },
    cityRegionPostal && {
      label: "city text fallback",
      precision: "city" as const,
      apply(url: URL) {
        url.searchParams.set("q", cityRegionPostal);
      }
    }
  ].filter(Boolean) as GeocodeCandidate[];
}

function isMainlandUsCoordinate(latitude: number, longitude: number) {
  return latitude >= 24 && latitude <= 50 && longitude >= -125 && longitude <= -66;
}

function countryMatches(result: NominatimResult) {
  return (
    normalizeText(result.address?.country_code) === "us" ||
    normalizeText(result.address?.country) === "united states" ||
    normalizeText(result.display_name).endsWith("united states")
  );
}

function stateMatches(profile: CustomerProfile, result: NominatimResult) {
  const expected = normalizeRegion(profile.region);
  if (!expected) return true;

  return [result.address?.state, result.address?.state_code, result.address?.region]
    .map(normalizeRegion)
    .filter(Boolean)
    .includes(expected);
}

function localityMatches(profile: CustomerProfile, result: NominatimResult) {
  const expected = normalizeText(profile.city);
  if (!expected) return false;

  return [
    result.address?.city,
    result.address?.town,
    result.address?.village,
    result.address?.hamlet,
    result.address?.municipality,
    result.address?.locality,
    result.address?.suburb
  ]
    .map(normalizeText)
    .filter(Boolean)
    .includes(expected);
}

function postalMatches(profile: CustomerProfile, result: NominatimResult) {
  const expected = postalFive(profile.postal_code);
  if (!expected) return false;
  return postalFive(result.address?.postcode) === expected;
}

function precisionFor(candidate: GeocodeCandidate, result: NominatimResult): GeocodePrecision {
  const type = normalizeText(result.addresstype || result.type);
  if (["house", "building", "residential", "commercial"].includes(type)) return "address";
  if (["road", "street"].includes(type)) return "street";
  if (["postcode"].includes(type)) return "postal";
  if (["city", "town", "village", "hamlet", "municipality", "locality"].includes(type)) return "city";
  return candidate.precision;
}

function reliableResult(profile: CustomerProfile, candidate: GeocodeCandidate, result: NominatimResult) {
  const latitude = Number.parseFloat(result.lat || "");
  const longitude = Number.parseFloat(result.lon || "");
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (!isMainlandUsCoordinate(latitude, longitude)) return null;
  if (!countryMatches(result)) return null;
  if (!stateMatches(profile, result)) return null;

  const matchesLocality = localityMatches(profile, result);
  const matchesPostal = postalMatches(profile, result);
  if (!matchesLocality && !matchesPostal) return null;

  return {
    latitude,
    longitude,
    precision: precisionFor(candidate, result),
    matchLabel: result.display_name || candidate.label
  };
}

async function findCoordinates(profile: CustomerProfile, email: string, userAgent: string) {
  const candidates = searchCandidates(profile);
  const attempts: Array<Record<string, unknown>> = [];

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    const url = new URL("https://nominatim.openstreetmap.org/search");
    setCommonSearchParams(url, email);
    candidate.apply(url);

    const response = await fetch(url, {
      headers: {
        "User-Agent": userAgent,
        "Accept": "application/json"
      }
    });

    if (!response.ok) {
      return {
        status: "failed" as const,
        error: `Geocoder returned ${response.status}`,
        attempts
      };
    }

    const data = await response.json();
    const results = Array.isArray(data) ? (data as NominatimResult[]) : [];
    const match = results.map((result) => reliableResult(profile, candidate, result)).find(Boolean);

    attempts.push({
      candidate: candidate.label,
      result_count: results.length
    });

    if (match) {
      return {
        status: "found" as const,
        ...match,
        attempts
      };
    }

    if (index < candidates.length - 1) {
      await sleep(1100);
    }
  }

  return {
    status: "not_found" as const,
    attempts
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
    const body = await req.json().catch(() => ({}));
    const limit = limitFrom(body.limit);
    const customerId = typeof body.customerId === "string" ? body.customerId : "";

    const { data: adminUser, error: adminError } = await supabase
      .from("admin_users")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();

    if (adminError) throw adminError;
    if (!adminUser) {
      return errorResponse("Admin access required.", 403);
    }

    let customersQuery = supabase
      .from("customer_profiles")
      .select("id, full_name, address_line1, address_line2, city, region, postal_code");

    if (customerId) {
      customersQuery = customersQuery.eq("id", customerId).limit(1);
    } else {
      customersQuery = customersQuery
        .is("latitude", null)
        .not("address_line1", "is", null)
        .not("address_line1", "eq", "")
        .limit(limit);
    }

    const { data: customers, error } = await customersQuery;

    if (error) throw error;

    const email = Deno.env.get("GEOCODER_EMAIL") || "";
    const userAgent =
      Deno.env.get("GEOCODER_USER_AGENT") ||
      "PolarPalsACRentals/1.0 (admin geocoding; https://polarpalsacrentals.github.io)";

    const results: Array<Record<string, unknown>> = [];

    for (let index = 0; index < (customers || []).length; index += 1) {
      const customer = customers[index] as CustomerProfile;
      const match = await findCoordinates(customer, email, userAgent);

      if (match.status === "failed") {
        results.push({
          id: customer.id,
          name: customer.full_name,
          status: "failed",
          error: match.error,
          attempts: match.attempts
        });
      } else if (match.status === "not_found") {
        results.push({
          id: customer.id,
          name: customer.full_name,
          status: "not_found",
          attempts: match.attempts
        });
      } else {
        const { error: updateError } = await supabase
          .from("customer_profiles")
          .update({
            latitude: match.latitude,
            longitude: match.longitude,
            geocoded_at: new Date().toISOString(),
            geocode_precision: match.precision,
            geocode_match_label: match.matchLabel
          })
          .eq("id", customer.id);

        if (updateError) throw updateError;

        results.push({
          id: customer.id,
          name: customer.full_name,
          status: "updated",
          latitude: match.latitude,
          longitude: match.longitude,
          precision: match.precision,
          match_label: match.matchLabel,
          attempts: match.attempts
        });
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
