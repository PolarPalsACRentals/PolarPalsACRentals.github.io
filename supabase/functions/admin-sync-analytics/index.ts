import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, getAuthenticatedUser, requiredEnv } from "../_shared/supabase.ts";
import { getStripe } from "../_shared/stripe.ts";
import { chargeFacts, subscriptionFact } from "../_shared/analytics-stripe.ts";
import type Stripe from "npm:stripe@16.12.0";

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed.', 405);
  let customerId: string | undefined;
  let authorized = false;
  const db = getAdminClient();
  try {
    const user = await getAuthenticatedUser(req, db);
    const { data: admin, error: adminError } = await db.from('admin_users').select('id').eq('id', user.id).maybeSingle();
    if (adminError) throw adminError;
    if (!admin) return errorResponse('Admin access required.', 403);
    authorized = true;
    const body = await req.json();
    if (typeof body.customerId !== 'string') return errorResponse('Customer ID required.');
    customerId = body.customerId;
    const { data: profile, error } = await db.from('customer_profiles').select('id,stripe_customer_id,stripe_subscription_id').eq('id', customerId).single();
    if (error) throw error;
    if (!profile.stripe_customer_id) throw new Error('This customer has no linked Stripe account.');
    const { data: saved, error: stateError } = await db.from('analytics_sync_state').select('*').eq('user_id', customerId).maybeSingle();
    if (stateError) throw stateError;
    if (saved && saved.stripe_customer_id !== profile.stripe_customer_id) throw new Error('Customer mapping changed. Review previously imported records before syncing.');
    let phase = !saved || body.restart === true ? 'subscriptions' : saved.phase;
    let cursor = !saved || body.restart === true ? null : saved.cursor;
    if (phase === 'done') return jsonResponse({ done: true });
    const stripe = getStripe();
    const priceId = requiredEnv('STRIPE_PRICE_ID');
    let processed = 0;
    const warnings: string[] = body.restart === true ? [] : saved?.warnings || [];
    if (!saved || body.restart === true) {
      const { error: initializeError } = await db.from('analytics_sync_state').upsert({ user_id: profile.id, stripe_customer_id: profile.stripe_customer_id, phase, cursor, last_error: null, warnings: [] });
      if (initializeError) throw initializeError;
    }
    if (phase === 'subscriptions') {
      const page = await stripe.subscriptions.list({ customer: profile.stripe_customer_id, status: 'all', limit: 20, ...(cursor ? { starting_after: cursor } : {}) });
      const facts = page.data.filter((s) => {
        if (s.metadata.supabase_user_id && s.metadata.supabase_user_id !== profile.id) return false;
        return s.metadata.supabase_user_id === profile.id || s.id === profile.stripe_subscription_id || s.items.data.some((i) => i.price.id === priceId);
      }).map((s) => subscriptionFact(s, profile.id));
      if (facts.length) {
        const { error } = await db.from('analytics_subscriptions').upsert(facts);
        if (error) throw error;
      }
      processed = page.data.length;
      cursor = page.has_more ? page.data.at(-1)!.id : null;
      if (!page.has_more) phase = 'charges';
    } else {
      const page = await stripe.charges.list({ customer: profile.stripe_customer_id, limit: 10,
        expand: ['data.balance_transaction'], ...(cursor ? { starting_after: cursor } : {}) });
      for (const charge of page.data) {
        const refunds: Stripe.Refund[] = [];
        if (charge.amount_refunded > 0) {
          for await (const refund of stripe.refunds.list({ charge: charge.id, limit: 100, expand: ['data.balance_transaction'] })) refunds.push(refund);
        }
        if (charge.disputed) warnings.push('Disputed payment found. Dispute debits, reversals and fees must be recorded as manual expense/revenue adjustments.');
        const facts = chargeFacts(charge, refunds, profile.id);
        if (facts.length) {
          const { error } = await db.from('analytics_financial_events').upsert(facts);
          if (error) throw error;
        }
      }
      processed = page.data.length;
      cursor = page.has_more ? page.data.at(-1)!.id : null;
      if (!page.has_more) phase = 'done';
    }
    const now = new Date().toISOString();
    const { error: saveError } = await db.from('analytics_sync_state').upsert({
      user_id: profile.id, stripe_customer_id: profile.stripe_customer_id, phase, cursor,
      started_at: body.restart === true || !saved ? now : saved.started_at,
      synced_at: phase === 'done' ? now : saved?.synced_at || null,
      last_error: null, warnings: [...new Set(warnings)]
    });
    if (saveError) throw saveError;
    return jsonResponse({ done: phase === 'done', phase, processed, warnings });
  } catch (error) {
    console.error('admin-sync-analytics failed', error);
    if (authorized && customerId) await db.from('analytics_sync_state').update({ last_error: error instanceof Error ? error.message : 'Import failed.' }).eq('user_id', customerId);
    return errorResponse(error instanceof Error ? error.message : 'Unable to sync analytics.');
  }
});
