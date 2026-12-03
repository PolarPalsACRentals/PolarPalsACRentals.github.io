import type Stripe from "npm:stripe@16.12.0";
import { selectSubscription, syncCustomerSubscription } from "./subscription-sync.ts";

const profile = { id: "user_1", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_old" };
function sub(id: string, status: string, created: number, customer = "cus_1", price = "price_rental") {
  return { id, status, created, customer, metadata: {}, items: { data: [{ price: { id: price }, quantity: 2 }] } } as unknown as Stripe.Subscription;
}
function assert(value: unknown) { if (!value) throw new Error("Assertion failed"); }
Deno.test("current subscription wins over canceled history and unrelated products", () => {
  assert(selectSubscription([sub("sub_old", "canceled", 1), sub("sub_new", "past_due", 2), sub("sub_other", "active", 3, "cus_1", "other")], profile, "price_rental")?.id === "sub_new");
});
Deno.test("unpaid remains the current subscription", () => {
  assert(selectSubscription([sub("sub_old", "canceled", 5), sub("sub_new", "unpaid", 2)], profile, "price_rental")?.id === "sub_new");
});
Deno.test("most recent terminal subscription and empty list", () => {
  assert(selectSubscription([sub("a", "canceled", 1), sub("b", "canceled", 2)], profile, "price_rental")?.id === "b");
  assert(selectSubscription([], profile, "price_rental") === null);
});
Deno.test("ambiguous subscriptions and customer mismatch are rejected", () => {
  for (const subscriptions of [[sub("a", "active", 1), sub("b", "past_due", 2)], [sub("a", "active", 1, "cus_wrong")]]) {
    let threw = false;
    try { selectSubscription(subscriptions, profile, "price_rental"); } catch { threw = true; }
    assert(threw);
  }
});
Deno.test("conflicting owner metadata is never linked", () => {
  const subscription = sub("sub_old", "active", 1);
  subscription.metadata.supabase_user_id = "different_user";
  assert(selectSubscription([subscription], profile, "price_rental") === null);
});
Deno.test("sync only writes billing fields and propagates database failures", async () => {
  Deno.env.set("STRIPE_PRICE_ID", "price_rental");
  const stripe = { subscriptions: { list: async function* () { yield sub("sub_new", "past_due", 2); } } };
  let payload: Record<string, unknown> = {};
  const db = { from: () => ({ update: (value: Record<string, unknown>) => {
    payload = value;
    const chain = { eq: () => chain, select: () => chain, maybeSingle: () => ({ data: null, error: new Error("database failed") }) };
    return chain;
  } }) };
  let message = "";
  try {
    await syncCustomerSubscription(stripe as unknown as Stripe, db as unknown as Parameters<typeof syncCustomerSubscription>[1], profile);
  } catch (error) { message = (error as Error).message; }
  assert(message === "database failed");
  assert(payload.subscription_status === "past_due");
  assert(!("service_status" in payload));
});
