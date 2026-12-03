import type Stripe from "npm:stripe@16.12.0";
import { cancelService } from "./cancel-service.ts";

const profile = { id: "user_1", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" };
function assert(value: unknown) { if (!value) throw new Error("Assertion failed"); }
function fixture(options: { status?: string; customer?: string; owner?: string; extra?: boolean; dbFail?: boolean; stripeFail?: boolean } = {}) {
  const subscription = { id: "sub_1", status: options.status || "active", customer: options.customer || "cus_1",
    metadata: options.owner ? { supabase_user_id: options.owner } : {}, created: 1,
    items: { data: [{ price: { id: "price_rental" } }] }, ended_at: 1700000000 } as unknown as Stripe.Subscription;
  const calls: { cancel: number; rpc: number; params?: unknown; record?: Record<string, unknown> } = { cancel: 0, rpc: 0 };
  const stripe = { subscriptions: {
    list: async function* () { yield subscription; if (options.extra) yield { ...subscription, id: "sub_2" }; },
    cancel: (_id: string, params: unknown) => {
      calls.cancel++; calls.params = params;
      if (options.stripeFail) throw new Error("Stripe unavailable");
      return Promise.resolve({ ...subscription, status: "canceled" });
    }
  } } as unknown as Stripe;
  const db = { rpc: (_name: string, record: Record<string, unknown>) => {
    calls.rpc++; calls.record = record;
    return Promise.resolve({ error: options.dbFail ? new Error("DB unavailable") : null });
  } } as unknown as Parameters<typeof cancelService>[1];
  return { stripe, db, calls };
}
async function run(f: ReturnType<typeof fixture>, expected = "sub_1") {
  Deno.env.set("STRIPE_PRICE_ID", "price_rental");
  return await cancelService(f.stripe, f.db, profile, "admin_1", expected, "Moving away");
}
Deno.test("cancellation stops billing before recording history, without a final invoice or proration", async () => {
  const f = fixture();
  const result = await run(f);
  assert(result.subscription_status === "canceled");
  assert(f.calls.cancel === 1 && f.calls.rpc === 1);
  assert(JSON.stringify(f.calls.params) === JSON.stringify({ invoice_now: false, prorate: false }));
  assert(f.calls.record?.p_reason === "Moving away" && f.calls.record?.p_admin_id === "admin_1");
  assert(f.calls.record?.p_ended_at === "2023-11-14T22:13:20.000Z");
});
Deno.test("wrong customer, owner, ambiguous subscriptions and stale selection cannot cancel", async () => {
  for (const [options, expected] of [
    [{ customer: "cus_wrong" }, "sub_1"], [{ owner: "other_user" }, "sub_1"],
    [{ extra: true }, "sub_1"], [{}, "sub_old"]
  ] as const) {
    const f = fixture(options);
    let failed = false;
    try { await run(f, expected); } catch { failed = true; }
    assert(failed && f.calls.cancel === 0 && f.calls.rpc === 0);
  }
});
Deno.test("Stripe failure never marks service ended", async () => {
  const f = fixture({ stripeFail: true });
  let failed = false;
  try { await run(f); } catch { failed = true; }
  assert(failed && f.calls.rpc === 0);
});
Deno.test("database failure reports billing already stopped, and retry skips Stripe cancellation", async () => {
  const f = fixture({ dbFail: true });
  let message = "";
  try { await run(f); } catch (error) { message = (error as Error).message; }
  assert(message.includes("Stripe billing has stopped") && f.calls.cancel === 1);
  const retry = fixture({ status: "canceled" });
  await run(retry);
  assert(retry.calls.cancel === 0 && retry.calls.rpc === 1);
});
Deno.test("expired subscriptions and missing billing mappings cannot be cancelled", async () => {
  const f = fixture({ status: "incomplete_expired" });
  let failed = false;
  try { await run(f); } catch { failed = true; }
  assert(failed && f.calls.cancel === 0);
  failed = false;
  try { await cancelService(f.stripe, f.db, { ...profile, stripe_customer_id: null }, "admin_1", "sub_1", null); } catch { failed = true; }
  assert(failed && f.calls.rpc === 0);
});
