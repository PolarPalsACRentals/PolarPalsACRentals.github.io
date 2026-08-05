import Stripe from "npm:stripe@16.12.0";
import { requiredEnv } from "./supabase.ts";

export function getStripe() {
  return new Stripe(requiredEnv("STRIPE_SECRET_KEY"), {
    apiVersion: "2024-06-20",
    httpClient: Stripe.createFetchHttpClient()
  });
}
