import type Stripe from "npm:stripe@16.12.0";

export function monthlySubscriptionAmount(subscription: Stripe.Subscription) {
  let amount = 0;
  for (const item of subscription.items.data) {
    const price = item.price;
    const recurring = price.recurring;
    if (!recurring || price.unit_amount === null || price.billing_scheme !== 'per_unit' || recurring.usage_type === 'metered') {
      throw new Error('Analytics requires fixed per-unit rental prices. Review this subscription pricing in Stripe.');
    }
    const factors = { month: 1, year: 1 / 12, week: 365.25 / 7 / 12, day: 365.25 / 12 };
    amount += (price.unit_amount * (item.quantity ?? 1) * factors[recurring.interval]) / recurring.interval_count;
  }
  // Base recurring amount: discounts, taxes and usage are deliberately not forecast.
  return Math.round(amount);
}

export function subscriptionFact(subscription: Stripe.Subscription, userId: string) {
  if (subscription.currency !== 'usd') throw new Error('Only USD subscriptions are supported in this dashboard.');
  const iso = (seconds: number | null) => seconds ? new Date(seconds * 1000).toISOString() : null;
  return {
    stripe_subscription_id: subscription.id, user_id: userId, status: subscription.status,
    started_at: iso(subscription.start_date || subscription.created), ended_at: iso(subscription.ended_at),
    cancel_requested_at: iso(subscription.canceled_at),
    scheduled_end_at: iso(subscription.cancel_at || (subscription.cancel_at_period_end ? subscription.current_period_end : null)),
    monthly_amount_cents: monthlySubscriptionAmount(subscription), currency: 'usd',
    livemode: subscription.livemode, synced_at: new Date().toISOString()
  };
}

export function chargeFacts(charge: Stripe.Charge, refunds: Stripe.Refund[], userId: string) {
  if (!charge.paid || !charge.captured || charge.status !== 'succeeded') return [];
  if (charge.currency !== 'usd') throw new Error('Non-USD payment found. Currency conversion is not supported.');
  if (charge.balance_transaction && typeof charge.balance_transaction === 'string') throw new Error('Stripe processing fee was not expanded. Retry the sync.');
  const fact = (id: string, type: string, cents: number, created: number, objectId: string) => ({
    source_id: id, user_id: userId, event_type: type, amount_cents: cents,
    occurred_at: new Date(created * 1000).toISOString(), stripe_object_id: objectId,
    currency: 'usd', livemode: charge.livemode, synced_at: new Date().toISOString()
  });
  const facts = [fact(`payment:${charge.id}`, 'payment', charge.amount_captured, charge.created, charge.id)];
  const balance = charge.balance_transaction;
  if (balance && typeof balance !== 'string' && balance.currency !== 'usd') throw new Error('Stripe settlement fees are not in USD. Reconcile currency conversion before importing.');
  if (balance && typeof balance !== 'string') facts.push(fact(`fee:${balance.id}`, 'fee', balance.fee, balance.created, balance.id));
  for (const refund of refunds) {
    if (refund.status !== 'succeeded') continue;
    facts.push(fact(`refund:${refund.id}`, 'refund', refund.amount, refund.created, refund.id));
    if (typeof refund.balance_transaction === 'string') throw new Error('Refund fee was not expanded. Retry sync.');
    const refundBalance = refund.balance_transaction;
    if (refundBalance && refundBalance.currency !== 'usd') throw new Error('Refund settlement fees are not in USD.');
    if (refundBalance) facts.push(fact(`fee:${refundBalance.id}`, 'fee', refundBalance.fee, refundBalance.created, refundBalance.id));
  }
  return facts;
}
