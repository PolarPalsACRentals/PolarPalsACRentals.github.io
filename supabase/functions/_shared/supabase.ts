import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";

export function requiredEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function defaultSupabaseSecretKey() {
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (!secretKeys) return "";

  try {
    const parsed = JSON.parse(secretKeys) as Record<string, string>;
    return parsed.default || Object.values(parsed)[0] || "";
  } catch {
    return "";
  }
}

export function getAdminClient() {
  const adminKey =
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    defaultSupabaseSecretKey() ||
    Deno.env.get("PROJECT_ADMIN_KEY");

  if (!adminKey) {
    throw new Error("Missing Supabase admin key. Hosted Edge Functions should provide one automatically.");
  }

  return createClient(requiredEnv("SUPABASE_URL"), adminKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}

export async function getAuthenticatedUser(req: Request, supabase: SupabaseClient): Promise<User> {
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace("Bearer ", "");

  if (!token) {
    throw new Error("Missing Authorization header.");
  }

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    throw new Error("Invalid or expired session.");
  }

  return data.user;
}

export function normalizeSiteUrl(req: Request) {
  const configured = Deno.env.get("SITE_URL");
  const fallbackOrigin = req.headers.get("Origin") || "http://localhost:8000";
  return (configured || fallbackOrigin).replace(/\/$/, "");
}
