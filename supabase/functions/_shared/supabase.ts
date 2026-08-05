import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2.45.4";

export function requiredEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export function getAdminClient() {
  return createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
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
