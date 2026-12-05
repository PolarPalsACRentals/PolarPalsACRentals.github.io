// Pure calculations shared by the admin dashboard and automated tests. All money
// is integer USD cents. Day-only entries use America/New_York business dates.
export const REPORT_TIMEZONE = 'America/New_York';
const DAY = 86400000;
/** @param {Date|string} [value] */
export function businessDay(value = new Date()) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}
export function operationCost(operation) {
  const miles = Number(operation.distance_miles);
  const mpg = Number(operation.average_mpg);
  const price = Number(operation.fuel_price_per_gallon);
  if (![miles, mpg, price].every(Number.isFinite) || miles < 0 || mpg <= 0 || price < 0) throw new Error('Enter valid miles, MPG, and fuel price.');
  const estimatedFuel = Math.round(miles / mpg * price * 100);
  const fuel = operation.actual_fuel_cost_cents == null ? estimatedFuel : Number(operation.actual_fuel_cost_cents);
  const extras = ['labor_cost_cents', 'supplies_cost_cents', 'tolls_cost_cents'].reduce((sum, key) => sum + Number(operation[key] || 0), 0);
  if (!Number.isFinite(fuel + extras) || fuel < 0 || extras < 0) throw new Error('Operation costs cannot be negative.');
  return { fuel, estimatedFuel, gallons: miles / mpg, total: fuel + extras, fuelIsEstimate: operation.actual_fuel_cost_cents == null };
}
export function buildLedger(data) {
  const rows = [];
  const add = (source, id, date, kind, category, description, amount, estimated = false, customerId = null) => rows.push({ source, id, date: businessDay(date), kind, category, description, amount: Number(amount), estimated, customerId });
  for (const e of data.events || []) {
    if (e.livemode === false) continue;
    add('stripe', e.source_id, e.occurred_at, e.event_type === 'fee' ? 'expense' : 'revenue', e.event_type,
      `Stripe ${e.event_type} ${e.stripe_object_id}`, (e.event_type === 'refund' ? -1 : 1) * e.amount_cents, false, e.user_id);
  }
  for (const unit of data.inventory || []) add('inventory', unit.id, unit.purchased_on, 'expense', 'equipment', `A/C purchase ${unit.asset_tag}`, unit.purchase_price_cents);
  for (const op of data.operations || []) {
    if (op.status !== 'completed') continue;
    const cost = operationCost(op);
    add('operation', op.id, op.performed_on, 'expense', 'fuel', `${op.operation_type} fuel`, cost.fuel, cost.fuelIsEstimate, op.customer_id);
    for (const [field, category] of [['labor_cost_cents', 'paid labor'], ['supplies_cost_cents', 'supplies'], ['tolls_cost_cents', 'tolls']]) {
      if (Number(op[field])) add('operation', op.id, op.performed_on, 'expense', category, `${op.operation_type} ${category}`, op[field], false, op.customer_id);
    }
  }
  for (const e of data.entries || []) add('manual', e.id, e.occurred_on, e.entry_type, e.category, e.description, e.amount_cents, false, e.customer_id);
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
export function summarize(rows) {
  const sum = (kind) => rows.filter((r) => r.kind === kind).reduce((n, r) => n + r.amount, 0);
  const revenue = sum('revenue'), expenses = sum('expense');
  const profit = revenue - expenses;
  const financingIn = sum('owner_funding') + sum('loan_proceeds');
  const financingOut = sum('loan_principal_payment') + sum('owner_draw');
  return { revenue, expenses, profit, margin: revenue > 0 ? profit / revenue : null,
    financingIn, financingOut, cashMovement: profit + financingIn - financingOut,
    estimatedFuel: rows.filter((r) => r.estimated).reduce((n, r) => n + r.amount, 0),
    fees: rows.filter((r) => r.source === 'stripe' && r.category === 'fee').reduce((n, r) => n + r.amount, 0) };
}
export function monthlySeries(rows, start, end) {
  const series = [];
  const date = new Date(start.slice(0, 7) + '-01T00:00:00Z');
  const last = end.slice(0, 7);
  let cumulative = summarize(rows.filter((r) => r.date < start)).profit;
  while (date.toISOString().slice(0, 7) <= last && series.length < 1200) {
    const month = date.toISOString().slice(0, 7);
    const totals = summarize(rows.filter((r) => r.date.slice(0, 7) === month && r.date >= start && r.date <= end));
    cumulative += totals.profit;
    series.push({ month, ...totals, cumulative });
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return series;
}
export function retentionStats(subscriptions, asOf = new Date(), requests = []) {
  const now = new Date(asOf).getTime();
  const sample = subscriptions.filter((s) => s.livemode !== false && !['incomplete','incomplete_expired'].includes(s.status))
    .filter((s) => new Date(s.started_at).getTime() <= now)
    .map((s) => {
      const end = s.ended_at ? new Date(s.ended_at).getTime() : null;
      return { ...s, days: Math.max(0, ((end != null && end <= now ? end : now) - new Date(s.started_at).getTime()) / DAY), completed: end != null && end <= now };
    });
  const completed = sample.filter((s) => s.completed), ongoing = sample.filter((s) => !s.completed);
  const mean = (rows, field = 'days') => rows.length ? rows.reduce((n, s) => n + s[field], 0) / rows.length : null;
  // Kaplan-Meier: active subscriptions are right-censored, never fake cancellations.
  const eventTimes = [...new Set(completed.map((s) => s.days))].sort((a, b) => a - b);
  let survival = 1, median = null;
  const curve = eventTimes.map((time) => {
    const atRisk = sample.filter((s) => s.days >= time).length;
    const events = completed.filter((s) => s.days === time).length;
    survival *= 1 - events / atRisk;
    if (median === null && survival <= 0.5) median = time;
    return { days: time, survival, atRisk };
  });
  const retention = (days) => {
    const estimate = curve.filter((p) => p.days <= days).at(-1)?.survival ?? 1;
    if (!sample.some((s) => s.days >= days) && estimate > 0) return null;
    return estimate;
  };
  const monthEnd = new Date(Date.UTC(new Date(asOf).getUTCFullYear(), new Date(asOf).getUTCMonth(), 1));
  const monthStart = new Date(monthEnd); monthStart.setUTCMonth(monthStart.getUTCMonth() - 1);
  const base = sample.filter((s) => new Date(s.started_at) < monthStart && (!s.ended_at || new Date(s.ended_at) >= monthStart));
  const churned = base.filter((s) => s.ended_at && new Date(s.ended_at) >= monthStart && new Date(s.ended_at) < monthEnd);
  const requestDurations = sample.map((s) => {
    const request = requests.filter((r) => r.user_id === s.user_id && !['denied','cancelled'].includes(r.status) &&
      new Date(r.created_at) >= new Date(s.started_at) && new Date(r.created_at) <= new Date(asOf) &&
      (!s.ended_at || new Date(r.created_at) <= new Date(s.ended_at)))
      .sort((a,b) => a.created_at.localeCompare(b.created_at))[0];
    const date = request?.created_at || s.cancel_requested_at;
    return date && new Date(date) <= new Date(asOf) ? { days: Math.max(0, (new Date(date) - new Date(s.started_at)) / DAY) } : null;
  }).filter(Boolean);
  return { sampleSize: sample.length, completedCount: completed.length, ongoingCount: ongoing.length,
    meanCompletedDays: mean(completed), meanOngoingDays: mean(ongoing), medianSurvivalDays: median,
    meanRequestDays: mean(requestDurations), requestCount: requestDurations.length,
    retention30: retention(30), retention90: retention(90), retention180: retention(180), curve,
    churnRate: base.length ? churned.length / base.length : null, churnBase: base.length, churned: churned.length,
    churnMonth: monthStart.toISOString().slice(0, 7) };
}
export function forecast(data, lifetimeProfit, asOf = new Date()) {
  const settings = data.settings || {};
  const asOfDate = new Date(asOf);
  const active = (data.subscriptions || []).filter((s) => s.livemode !== false && s.status === 'active' &&
    new Date(s.started_at) <= asOfDate && (!s.scheduled_end_at || new Date(s.scheduled_end_at) > asOfDate) && (!s.ended_at || new Date(s.ended_at) > asOfDate));
  const mrr = active.reduce((n, s) => n + Number(s.monthly_amount_cents), 0);
  const debt = (data.debts || []).reduce((n, d) => n + Number(d.balance_cents), 0);
  const debtPayments = (data.debts || []).filter((d) => Number(d.balance_cents) > 0).reduce((n, d) => n + Number(d.monthly_payment_cents), 0);
  const fixedCosts = Number(settings.monthly_overhead_cents || 0) + Number(settings.forecast_monthly_trip_cost_cents || 0) + Number(settings.forecast_monthly_inventory_cents || 0);
  const feeRate = Number(settings.forecast_fee_percent || 0) / 100;
  const runRate = Math.round(mrr * (1 - feeRate) - fixedCosts);
  const deficit = Math.max(0, -lifetimeProfit);
  let balance = lifetimeProfit, breakEvenMonths = balance >= 0 ? 0 : null;
  const points = [];
  // Fractional months end on the same day relative to today without date overflow.
  const anchor = asOfDate.getTime();
  for (let month = 1; month <= 120; month++) {
    const start = anchor + (month - 1) * 365.25 / 12 * DAY;
    const end = anchor + month * 365.25 / 12 * DAY;
    const receipts = active.reduce((n, s) => {
      const knownEnd = s.scheduled_end_at ? new Date(s.scheduled_end_at).getTime() : Infinity;
      const fraction = Math.max(0, Math.min(1, (knownEnd - start) / (end - start)));
      return n + Number(s.monthly_amount_cents) * fraction;
    }, 0);
    const net = Math.round(receipts * (1 - feeRate) - fixedCosts);
    balance += net;
    if (breakEvenMonths === null && balance >= 0) breakEvenMonths = month;
    points.push({ month, revenue: Math.round(receipts), net, cumulative: balance });
  }
  return { mrr, activeCount: active.length, debt, debtPayments, runRate, afterDebtPayments: runRate - debtPayments,
    deficit, breakEvenMonths, points, fixedCosts, feeRate };
}
export function csvExport(rows) {
  // Prevent spreadsheet formula execution in free-text cells.
  const safe = (value) => {
    let text = String(value ?? '');
    if (/^[\s]*[=+@-]/.test(text) && typeof value !== 'number') text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return [['date','source','category','kind','description','amount_usd','estimated','record_id'],
    ...rows.map((r) => [r.date,r.source,r.category,r.kind,r.description,Number((r.amount/100).toFixed(2)),r.estimated,r.id])]
    .map((row) => row.map(safe).join(',')).join('\r\n');
}
