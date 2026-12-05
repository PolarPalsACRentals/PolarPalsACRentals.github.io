import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { geoapifyDrivingMiles } from "../_shared/geoapify-route.ts";
import { drivingMiles } from "../_shared/trip-route.ts";
import { getAdminClient, getAuthenticatedUser } from "../_shared/supabase.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed.', 405);
  try {
    const db = getAdminClient();
    const user = await getAuthenticatedUser(req, db);
    const { data: admin, error } = await db.from('admin_users').select('id').eq('id', user.id).maybeSingle();
    if (error) throw error;
    if (!admin) return errorResponse('Admin access required.', 403);
    const geoKey = Deno.env.get('GEOAPIFY_API_KEY');
    const key = Deno.env.get('GOOGLE_MAPS_API_KEY');
    if (!geoKey && !key) return errorResponse('Driving-distance lookup needs a Geoapify API key or Google Routes API key. Geoapify offers a free account without a credit card. Enter total trip miles manually until a key is configured.', 409);
    const body = await req.json();
    if (typeof body.destination !== 'string' || !body.destination.trim() || body.destination.length > 1000) return errorResponse('A destination address is required.');
    const { data: settings, error: settingsError } = await db.from('business_settings').select('headquarters_address').eq('id', true).single();
    if (settingsError) throw settingsError;
    if (!settings.headquarters_address) throw new Error('Save your headquarters address first.');
    if (geoKey) {
      const result = await geoapifyDrivingMiles(geoKey, settings.headquarters_address, body.destination.trim(), body.roundTrip !== false);
      return jsonResponse({ ...result, source: 'geoapify', origin: settings.headquarters_address });
    }
    const totalMiles = await drivingMiles(key!, settings.headquarters_address, body.destination.trim(), body.roundTrip !== false);
    return jsonResponse({ totalMiles, source: 'google_routes', origin: settings.headquarters_address });
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : 'Unable to estimate trip.');
  }
});
