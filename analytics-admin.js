import { businessDay, operationCost, buildLedger, summarize, monthlySeries, retentionStats, forecast, csvExport } from './analytics-core.js';

const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v) => v == null ? 'Not enough data' : `${(v * 100).toFixed(1)}%`;
const age = (v) => v == null ? 'Not enough data' : `${v.toFixed(1)} days`;
const num = (name, label, options = '') => `<label>${label}<input name="${name}" type="number" ${options.includes('min=') ? '' : 'min="0"'} ${options.includes('step=') ? '' : 'step="0.01"'} ${options}></label>`;
const text = (name, label, options = '') => `<label>${label}<input name="${name}" ${options}></label>`;
const select = (name, label, values) => `<label>${label}<select name="${name}">${values.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>`;
const notes = '<label class="span-two">Notes<textarea name="notes" rows="2" maxlength="5000"></textarea></label>';
const submit = (label) => `<div class="form-actions"><button class="button" type="submit">${label}</button><button class="ghost-button" type="reset">Clear form</button></div>`;
const table = (heads, rows) => `<div class="table-wrap"><table class="admin-table"><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${heads.length}">No records yet.</td></tr>`}</tbody></table></div>`;
const row = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const editButton = (table, id) => `<button class="ghost-button" type="button" data-edit-table="${table}" data-id="${esc(id)}">Edit</button>`;

export function initAnalytics(db, { toast }) {
  const root = document.querySelector('#businessAnalytics');
  if (!root) return { load: async () => {}, reset() {} };
  root.innerHTML = `
    <div class="panel-heading"><div><p class="eyebrow">Business performance</p><h2>Analytics and operations</h2></div>
      <div class="detail-actions"><button class="button button-secondary" id="analyticsRefresh" type="button">Refresh reports</button><button class="button" id="analyticsSync" type="button">Sync Stripe history</button><button class="ghost-button" id="analyticsStopSync" type="button" hidden>Stop sync</button></div></div>
    <p id="analyticsStatus" role="status" aria-live="polite">Loading business records…</p>
    <p class="dashboard-note">USD cash-based management reports. Equipment purchases count when purchased. Completed operations include estimated fuel unless you enter its actual cost. Owner funding and loan principal are separate from profit. Amounts reflect the records entered here, not an accounting or bank reconciliation.</p>
    <div class="admin-filters"><label>Report from<input type="date" id="analyticsFrom"></label><label>Through<input type="date" id="analyticsTo"></label><button class="ghost-button" id="analyticsAllTime" type="button">All time</button><button class="ghost-button" id="analyticsExport" type="button">Export ledger CSV</button></div>
    <div id="analyticsMetrics" class="analytics-metrics"></div>
    <div class="analytics-columns"><div class="work-panel"><h3>Monthly revenue and expenses</h3><p>Bars show selected-period receipts and costs. The line shows lifetime cumulative cash profit through each month, including estimated fuel.</p><div id="analyticsChart"></div><details><summary>Chart data</summary><div id="analyticsChartTable"></div></details></div>
      <div class="work-panel"><h3>Profitability forecast</h3><div id="analyticsForecast"></div><p class="dashboard-note">Uses active subscriptions at base prices before discounts, with expected fees and the monthly costs below. Known scheduled cancellations reduce future revenue. Assumes no new customers, other churn, taxes, or inflation. Unrecorded costs and discounts can make the estimate optimistic. Debt payments affect cash after financing, not operating profit.</p></div></div>
    <div class="analytics-columns"><div class="work-panel"><h3>Subscription retention</h3><div id="analyticsRetention"></div><p class="dashboard-note">Completed subscription lengths are observed history. Active subscriptions are still ongoing and are censored in survival estimates. A median that has not been reached is not a predicted cancellation date.</p></div><div class="work-panel"><h3>Expense breakdown and cancellation reasons</h3><div id="analyticsBreakdown"></div><div id="analyticsReasons"></div></div></div>
    <details class="work-panel" open><summary>Headquarters, vehicle and forecast settings</summary>
      <form id="analyticsSettingsForm" class="analytics-form">
        ${text('headquarters_address','Headquarters address','required maxlength="1000" class="span-two" placeholder="100 Main St, Richmond, VA 23220"')}
        <p class="span-two dashboard-note">Address format: <strong>street number and street, city, state ZIP</strong>. Example: 100 Main St, Richmond, VA 23220. A rural address may be matched to its county instead of its mailing city; you can review an exact street-address match before using it.</p>
        ${text('vehicle_name','Company vehicle','maxlength="200"')}
        ${num('average_mpg','Average MPG','required min="0.1" max="300" step="0.001"')}
        ${num('fuel_price_per_gallon','Fuel price per US gallon ($)','required max="100" step="0.001"')}
        ${text('fuel_price_as_of','Fuel price checked on','type="date" required')}
        ${num('monthly_overhead_cents','Expected monthly overhead ($)','required')}
        ${num('forecast_monthly_trip_cost_cents','Expected monthly trip costs including fuel ($)','required')}
        ${num('forecast_monthly_inventory_cents','Expected monthly equipment purchases ($)','required')}
        ${num('forecast_fee_percent','Expected payment fees (%)','required max="100"')}
        <p class="span-two dashboard-note">Forecast settings do not create historical expenses. Record rent, insurance, repairs and other paid bills in the ledger. Fuel is manually updated; a saved trip keeps the MPG and price used at that time.</p>
        <button class="button" type="submit">Save business settings</button>
      </form>
    </details>
    <details class="work-panel"><summary>A/C inventory and purchase costs</summary>
      <p>Each unit purchase is counted once in expenses, even if the unit is later retired. Do not enter the same purchase in the expense ledger. Inventory assignments are separate from Stripe subscription quantity and customer service stage.</p>
      <form id="analyticsInventoryForm" class="analytics-form" data-table="inventory_units"><input type="hidden" name="id">
        ${text('asset_tag','Asset tag','required maxlength="100" placeholder="AC-001"')}${text('model','Brand and model','maxlength="200"')}${text('serial_number','Serial number','maxlength="200"')}
        ${text('purchased_on','Purchase date','type="date" required')}${num('purchase_price_cents','Price paid including tax ($)','required')}
        ${select('status','Inventory status',[['available','Available'],['installed','Installed'],['maintenance','Maintenance'],['retired','Retired']])}
        ${select('customer_id','Assigned customer',[['','No customer']])}${notes}${submit('Save unit')}
      </form><div id="analyticsInventoryList"></div>
    </details>
    <details class="work-panel"><summary>Trips and service operations</summary>
      <p>Use a customer's saved address or enter a store/supplier address. Total trip miles must include every leg. Only completed operations enter expense reports; planned operations remain estimates.</p>
      <form id="analyticsOperationsForm" class="analytics-form" data-table="service_operations"><input type="hidden" name="id"><input type="hidden" name="mileage_source" value="manual">
        ${select('operation_type','Operation',[['purchase','Purchase pickup'],['installation','Install'],['maintenance','Maintenance'],['replacement','Replace'],['retrieval','Retrieve']])}
        ${select('status','Status',[['planned','Planned'],['completed','Completed'],['cancelled','Cancelled']])}
        ${text('performed_on','Operation date','type="date" required')}
        ${select('customer_id','Customer destination',[['','Store or other address']])}<fieldset class="operation-unit-picker span-two"><legend>Related inventory units</legend><p>Select every unit handled on this trip. Mileage and trip costs are counted once.</p><div id="analyticsOperationUnits"></div><output id="analyticsUnitCount" aria-live="polite">0 units selected</output></fieldset>
        ${text('origin_address','Origin address','required maxlength="1000"')}<button class="ghost-button" id="analyticsUseHeadquarters" type="button">Use saved headquarters</button>${text('destination_address','Destination address','required maxlength="1000"')}
        <label>Trip type<select name="round_trip"><option value="true">Round trip</option><option value="false">One way</option></select></label>
        <button class="button button-secondary" id="analyticsRoute" type="button">Calculate miles from addresses</button>
        ${num('distance_miles','Total trip miles (all legs)','required max="100000" step="0.001"')}
        ${num('average_mpg','MPG snapshot','required min="0.1" max="300" step="0.001"')}${num('fuel_price_per_gallon','Fuel price snapshot ($/gallon)','required max="100" step="0.001"')}
        ${num('actual_fuel_cost_cents','Actual fuel cost, if known ($)','placeholder="Leave blank to estimate"')}
        ${num('labor_cost_cents','Paid labor ($)','value="0" required')}${num('supplies_cost_cents','Parts and supplies ($)','value="0" required')}${num('tolls_cost_cents','Tolls and parking ($)','value="0" required')}
        <output class="span-two" id="analyticsTripEstimate" aria-live="polite">Enter total miles, MPG, and fuel price to estimate this operation.</output>
        <p class="span-two dashboard-note">The origin defaults to your saved headquarters. You can enter another origin for this trip without changing your headquarters. Address lookup supports Geoapify (free account, no credit card) or Google Routes. A round trip includes the return driving route. Review matched addresses before saving. <a href="https://www.geoapify.com/">Powered by Geoapify</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>. Google Maps applies when Google Routes is used.</p>
        ${notes}${submit('Save operation')}
      </form><div id="analyticsOperationsList"></div>
    </details>
    <details class="work-panel"><summary>Expense and financing ledger</summary>
      <p>Enter bills, cash sales and opening historical costs. Do not repeat Stripe payments, unit purchases or completed trip costs. Record loan interest as an expense and principal as a financing payment.</p>
      <form id="analyticsEntriesForm" class="analytics-form" data-table="business_entries"><input type="hidden" name="id">
        ${text('occurred_on','Date','type="date" required')}
        ${select('entry_type','Entry type',[['expense','Operating expense'],['revenue','Non-Stripe cash revenue'],['owner_funding','Owner funding'],['loan_proceeds','Loan proceeds'],['loan_principal_payment','Loan principal payment'],['owner_draw','Owner draw']])}
        ${text('category','Category','required maxlength="100" placeholder="Insurance, rent, repairs, interest…"')}
        ${text('description','Description','required maxlength="1000"')}${num('amount_cents','Amount ($)','required min="0.01"')}${select('customer_id','Related customer',[['','Business wide']])}
        ${submit('Save entry')}
      </form><div id="analyticsEntriesList"></div>
    </details>
    <details class="work-panel"><summary>Outstanding debt balances</summary>
      <p>Track the current amount owed to each lender, separately from profit. Update balances after principal payments. Entering a debt balance does not create loan proceeds or an expense; record actual cash movements in the ledger. Forecast payments include principal and interest, but do not calculate loan payoff dates.</p>
      <form id="analyticsDebtsForm" class="analytics-form" data-table="business_debts"><input type="hidden" name="id">
        ${text('lender','Lender','required maxlength="200"')}${num('balance_cents','Remaining balance ($)','required')}${num('monthly_payment_cents','Monthly payment ($)','required')}${text('balance_as_of','Balance verified on','type="date" required')}${notes}${submit('Save debt')}
      </form><div id="analyticsDebtsList"></div>
    </details>
    <details class="work-panel"><summary>Imported Stripe history and data coverage</summary><p>Sync imports linked customers’ captured payments, successful refunds, processing fees and rental subscription history. It reads Stripe without changing subscriptions or charging cards. Test-mode records are excluded. Imported cash receipts include any taxes collected; enter tax remittances and dispute adjustments separately. Invoice credits and uncollected invoices are not cash receipts.</p><div id="analyticsCoverage"></div></details>
  `;
  const $ = (s) => root.querySelector(s);
  let data = {}, customers = [], generation = 0, loaded = false, running = false, stop = false;
  const forms = { inventory_units: $('#analyticsInventoryForm'), service_operations: $('#analyticsOperationsForm'), business_entries: $('#analyticsEntriesForm'), business_debts: $('#analyticsDebtsForm') };
  const field = (form, name) => form.elements.namedItem(name);
  const val = (form, name) => field(form, name).value;
  const set = (form, name, value) => { if (field(form, name)) field(form, name).value = value ?? ''; };
  const cents = (v, optional = false) => {
    if (optional && v === '') return null;
    const value = Number(v);
    if (!Number.isFinite(value) || value < 0 || value > 1000000000) throw new Error('Enter a valid nonnegative amount below one billion dollars.');
    return Math.round(value * 100);
  };
  const fail = (error) => { toast(error.message || 'Unable to load analytics.', 'error'); $('#analyticsStatus').textContent = error.message; };
  async function invoke(name, body) {
    const { data, error } = await db.functions.invoke(name, { body });
    if (error) {
      let message = 'Request failed. Please try again.';
      try { const details = await error.context?.json(); if (details?.error) message = details.error; } catch { /* Network errors. */ }
      throw new Error(message);
    }
    return data;
  }
  async function allRows(tableName, order = 'id') {
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await db.from(tableName).select('*').order(order).range(offset, offset + 499);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 500) return rows;
      if (rows.length >= 100000) throw new Error('Report exceeds 100,000 records. Use a server export before reporting larger history.');
    }
  }
  function fill(form, record) {
    form.reset();
    for (const [key, value] of Object.entries(record)) {
      if (field(form, key)) set(form, key, key.endsWith('_cents') && value != null ? (Number(value) / 100).toFixed(2) : value);
    }
    if (form === forms.service_operations) {
      const selected = new Set(operationUnitIds(record));
      for (const checkbox of form.querySelectorAll('[name="inventory_unit_ids"]')) checkbox.checked = selected.has(checkbox.value);
      updateUnitCount();
    }
    form.closest('details').open = true;
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    estimate();
  }
  function defaults(form) {
    for (const name of ['purchased_on','performed_on','occurred_on','balance_as_of']) set(form, name, businessDay());
    if (form === forms.service_operations) {
      set(form, 'origin_address', data.settings?.headquarters_address || '');
      set(form, 'average_mpg', data.settings?.average_mpg || '');
      set(form, 'fuel_price_per_gallon', data.settings?.fuel_price_per_gallon ?? '');
      set(form, 'mileage_source', 'manual');
      updateUnitCount();
      $('#analyticsTripEstimate').textContent = 'Enter total miles, MPG, and fuel price to estimate this operation.';
    }
  }
  function populateOptions() {
    const options = customers.map((c) => `<option value="${esc(c.id)}">${esc(c.full_name || c.email || 'Customer')}</option>`).join('');
    for (const form of Object.values(forms)) {
      const el = field(form, 'customer_id');
      if (el) { const old = el.value; el.innerHTML = '<option value="">No customer / other destination</option>' + options; el.value = old; }
    }
    const selected = new Set([...forms.service_operations.querySelectorAll('[name="inventory_unit_ids"]:checked')].map((el) => el.value));
    $('#analyticsOperationUnits').innerHTML = data.inventory.map((u) => `<label class="operation-unit-option"><input type="checkbox" name="inventory_unit_ids" value="${esc(u.id)}"><span><strong>${esc(u.asset_tag)}</strong> — ${esc(u.model)} <small>(${esc(u.status)})</small></span></label>`).join('') || '<p>No inventory yet. Add units in A/C inventory first, or save the trip without unit links.</p>';
    for (const checkbox of forms.service_operations.querySelectorAll('[name="inventory_unit_ids"]')) checkbox.checked = selected.has(checkbox.value);
    updateUnitCount();
  }
  function operationUnitIds(operation) {
    const links = (data.operationUnits || []).filter((link) => link.operation_id === operation.id).map((link) => link.inventory_unit_id);
    return links.length ? links : operation.inventory_unit_id ? [operation.inventory_unit_id] : [];
  }
  function updateUnitCount() {
    const count = forms.service_operations.querySelectorAll('[name="inventory_unit_ids"]:checked').length;
    $('#analyticsUnitCount').textContent = `${count} unit${count === 1 ? '' : 's'} selected`;
  }
  function estimate() {
    const f = forms.service_operations;
    try {
      if (val(f,'distance_miles') === '' || !val(f,'average_mpg') || val(f,'fuel_price_per_gallon') === '') { $('#analyticsTripEstimate').textContent = 'Enter total miles, MPG, and fuel price to estimate this operation.'; return; }
      const snapshot = Object.fromEntries(new FormData(f));
      for (const k of ['actual_fuel_cost_cents','labor_cost_cents','supplies_cost_cents','tolls_cost_cents']) snapshot[k] = cents(snapshot[k], k === 'actual_fuel_cost_cents');
      const cost = operationCost(snapshot);
      $('#analyticsTripEstimate').textContent = `${Number(snapshot.distance_miles).toFixed(2)} total miles ÷ ${snapshot.average_mpg} MPG = ${cost.gallons.toFixed(2)} gallons. ${cost.fuelIsEstimate ? 'Estimated' : 'Actual'} fuel: ${money(cost.fuel)}. Total operation: ${money(cost.total)}.`;
    } catch (error) { $('#analyticsTripEstimate').textContent = error.message; }
  }
  function cards(items) { return items.map(([label, value, detail = '']) => `<div class="admin-stat"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(detail)}</small></div>`).join(''); }
  function drawChart(series) {
    const shown = series.slice(-24), w = 900, h = 300, pad = 52;
    if (!shown.length) { $('#analyticsChart').innerHTML = '<p>No entries in this date range.</p>'; return; }
    const values = shown.flatMap((p) => [p.revenue,p.expenses,p.cumulative,0]);
    const min = Math.min(...values), max = Math.max(...values, 100), span = max - min || 100;
    const y = (v) => h - pad - (v - min) / span * (h - 2 * pad);
    const band = (w - 2 * pad) / shown.length;
    const x = (i) => pad + (i + 0.5) * band;
    const width = Math.min(band / 3, 20);
    const bars = shown.map((p, i) => {
      const bar = (value, dx, color, name) => `<rect x="${x(i)+dx}" y="${Math.min(y(0), y(value))}" width="${width}" height="${Math.max(1,Math.abs(y(value)-y(0)))}" fill="${color}"><title>${esc(`${p.month} ${name}: ${money(value)}`)}</title></rect>`;
      return bar(p.revenue,-width,'#197d72','revenue') + bar(p.expenses,0,'#d57629','expenses') + `<text x="${x(i)}" y="${h-15}" text-anchor="middle" font-size="11">${esc(p.month.slice(2))}</text>`;
    }).join('');
    $('#analyticsChart').innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="analyticsChartTitle analyticsChartDescription"><title id="analyticsChartTitle">Monthly cash performance</title><desc id="analyticsChartDescription">Green bars: revenue. Orange bars: expenses. Blue line: cumulative cash profit. Exact values are in the chart data table below.</desc><line x1="${pad}" y1="${y(0)}" x2="${w-pad}" y2="${y(0)}" stroke="#788896"/>${bars}<polyline points="${shown.map((p,i) => `${x(i)},${y(p.cumulative)}`).join(' ')}" fill="none" stroke="#2868b2" stroke-width="3"/>${shown.map((p,i) => `<circle cx="${x(i)}" cy="${y(p.cumulative)}" r="4" fill="#2868b2"><title>${esc(`${p.month} cumulative: ${money(p.cumulative)}`)}</title></circle>`).join('')}<text x="4" y="${pad-8}" font-size="11">${esc(money(max))}</text><text x="4" y="${h-pad+18}" font-size="11">${esc(money(min))}</text></svg><p class="analytics-legend"><span>● Revenue</span><span>● Expenses</span><span>● Cumulative cash profit</span></p>${series.length > 24 ? '<p>Chart shows the latest 24 months. The table and export include the full selected range.</p>' : ''}`;
    $('#analyticsChartTable').innerHTML = table(['Month','Revenue','Expenses','Cash profit','Lifetime cumulative'],series.map((p) => row([p.month,money(p.revenue),money(p.expenses),money(p.profit),money(p.cumulative)])));
  }
  function render() {
    if (!loaded) return;
    const from = $('#analyticsFrom').value || '1900-01-01', to = $('#analyticsTo').value || businessDay();
    if (from > to) { toast('Report start must be on or before its end.', 'warning'); return; }
    const ledger = buildLedger(data).filter((r) => r.date <= businessDay());
    const range = ledger.filter((r) => r.date >= from && r.date <= to);
    const totals = summarize(range), lifetime = summarize(ledger), projection = forecast(data, lifetime.profit);
    $('#analyticsMetrics').innerHTML = cards([
      ['Revenue collected',money(totals.revenue),'Selected dates; refunds deducted'],['Total expenses',money(totals.expenses),`${money(totals.estimatedFuel)} is estimated fuel`],
      ['Cash profit / loss',money(totals.profit),'Selected dates; includes equipment purchases'],['Cash profit margin',pct(totals.margin),'Cash result ÷ revenue'],
      ['Lifetime unrecovered costs',money(projection.deficit),'Expenses not yet covered by revenue'],['Outstanding debt',money(projection.debt),'Entered current lender balances; separate from losses'],
      ['Base monthly recurring revenue',money(projection.mrr),`${projection.activeCount} active subscriptions; before discounts`],['Cash movement incl. financing',money(totals.cashMovement),'Includes funding, loan principal and draws']
    ]);
    let chartFrom = from;
    if (from === '1900-01-01') chartFrom = ledger[0]?.date || businessDay();
    if (chartFrom > to) chartFrom = to;
    drawChart(monthlySeries(ledger, chartFrom, to));
    const be = projection.breakEvenMonths;
    $('#analyticsForecast').innerHTML = cards([
      ['Monthly operating cash surplus',money(projection.runRate),'Base MRR − estimated fees − expected monthly costs'],
      ['After scheduled debt payments',money(projection.afterDebtPayments),'Near-term cash available after financing'],
      ['Cumulative cost recovery',be === 0 ? (lifetime.profit > 0 ? 'Recorded costs recovered' : 'No recorded deficit') : be == null ? 'Not projected within 10 years' : `About ${be} month${be===1?'':'s'}`,'Lifetime costs recovered under stated assumptions']
    ]) + `<p>Expected monthly costs: ${money(projection.fixedCosts)} plus ${(projection.feeRate*100).toFixed(2)}% payment fees. Historical cash profit: ${money(lifetime.profit)}.</p>`;
    const retention = retentionStats(data.subscriptions, new Date(), data.requests);
    $('#analyticsRetention').innerHTML = cards([
      ['Average completed subscription',age(retention.meanCompletedDays),`${retention.completedCount} completed subscriptions`],
      ['Average current subscription age',age(retention.meanOngoingDays),`${retention.ongoingCount} ongoing subscriptions`],
      ['Median time until subscription ends',retention.medianSurvivalDays == null ? 'Not reached' : age(retention.medianSurvivalDays),`${retention.sampleSize} subscriptions; survival estimate`],
      ['Average time to cancellation request',age(retention.meanRequestDays),`${retention.requestCount} requests; customer submission dates when available, otherwise Stripe cancellation timestamps`],
      ['30 / 90 / 180 day retention',[retention.retention30,retention.retention90,retention.retention180].map(pct).join(' / '),'Shown only where follow-up reaches that age'],
      ['Previous month subscription churn',pct(retention.churnRate),`${retention.churnMonth}: ${retention.churned} ended / ${retention.churnBase} active at start`]
    ]);
    const categories = new Map();
    for (const r of range.filter((r) => r.kind === 'expense')) categories.set(r.category,(categories.get(r.category)||0)+r.amount);
    $('#analyticsBreakdown').innerHTML = table(['Expense category','Amount'],[...categories].sort((a,b) => b[1]-a[1]).map(([name, amount]) => row([esc(name),money(amount)])));
    const reasons = new Map();
    for (const c of data.cancellations.filter((c) => businessDay(c.ended_at) >= from && businessDay(c.ended_at) <= to)) {
      const reason = c.customer_reason || c.reason || 'No reason provided'; reasons.set(reason,(reasons.get(reason)||0)+1);
    }
    $('#analyticsReasons').innerHTML = '<h4>Recorded cancellation reasons</h4>' + table(['Reason','Count'],[...reasons].map(([reason,count]) => row([esc(reason),count])));
    const customerName = (id) => customers.find((c) => c.id === id)?.full_name || '—';
    $('#analyticsInventoryList').innerHTML = `<p>${data.inventory.filter((u) => u.status === 'installed').length} installed / ${data.inventory.length} units registered. ${data.inventory.filter((u) => u.status === 'available').length} available. Purchase cost ${money(data.inventory.reduce((n,u) => n+Number(u.purchase_price_cents),0))}.</p>` + table(['Asset','Model','Purchase','Cost','Status','Customer',''],data.inventory.map((u) => row([esc(u.asset_tag),esc(u.model),u.purchased_on,money(u.purchase_price_cents),esc(u.status),esc(customerName(u.customer_id)),editButton('inventory_units',u.id)])));
    $('#analyticsOperationsList').innerHTML = table(['Date','Operation','Related units','Destination','Status','Miles','Total cost',''],data.operations.slice().reverse().map((o) => row([o.performed_on,esc(o.operation_type),operationUnitIds(o).map((id) => esc(data.inventory.find((u) => u.id === id)?.asset_tag || 'Unknown unit')).join(', ') || '—',esc(o.destination_address),esc(o.status),Number(o.distance_miles).toFixed(2),money(operationCost(o).total),editButton('service_operations',o.id)])));
    $('#analyticsEntriesList').innerHTML = table(['Date','Type','Category','Description','Amount',''],data.entries.slice().reverse().map((e) => row([e.occurred_on,esc(e.entry_type),esc(e.category),esc(e.description),money(e.amount_cents),editButton('business_entries',e.id)])));
    $('#analyticsDebtsList').innerHTML = table(['Lender','Balance','Monthly payment','Verified on',''],data.debts.map((d) => row([esc(d.lender),money(d.balance_cents),money(d.monthly_payment_cents),d.balance_as_of,editButton('business_debts',d.id)])));
    $('#analyticsCoverage').innerHTML = table(['Customer','Import phase','Last complete sync','Warnings'],customers.filter((c) => c.stripe_customer_id).map((c) => {
      const state = data.syncState.find((s) => s.user_id === c.id);
      return row([esc(c.full_name || c.email),esc(state?.phase || 'Not imported'),esc(state?.synced_at ? new Date(state.synced_at).toLocaleString() : 'Never'),esc([state?.last_error, ...(state?.warnings || [])].filter(Boolean).join(' '))]);
    }));
    const linked = customers.filter((c) => c.stripe_customer_id).length;
    const complete = data.syncState.filter((s) => s.phase === 'done' && customers.some((c) => c.id===s.user_id && c.stripe_customer_id===s.stripe_customer_id)).length;
    const test = data.events.filter((e) => e.livemode===false).length;
    $('#analyticsStatus').textContent = `Loaded ${businessDay()}. Stripe history complete for ${complete}/${linked} linked customers. ${data.events.length} imported cash events (${test} test-mode events excluded). ${complete<linked ? 'Reports are incomplete until all linked customers are synced.' : 'Sync again to include new payments, refunds and subscription changes.'}`;
  }
  async function load(nextCustomers = customers) {
    if (!db) return;
    const ticket = ++generation;
    customers = nextCustomers;
    try {
      const names = { inventory:'inventory_units',operations:'service_operations',operationUnits:'service_operation_units',entries:'business_entries',debts:'business_debts',events:'analytics_financial_events',subscriptions:'analytics_subscriptions',syncState:'analytics_sync_state',cancellations:'service_cancellations',requests:'cancellation_requests' };
      const [settings, ...results] = await Promise.all([
        db.from('business_settings').select('*').eq('id',true).single(),
        ...Object.entries(names).map(async ([key, name]) => [key, await allRows(name, key==='events'?'source_id':key==='subscriptions'?'stripe_subscription_id':key==='syncState'?'user_id':'id')])
      ]);
      if (ticket !== generation) return;
      if (settings.error) throw settings.error;
      data = { settings:settings.data, ...Object.fromEntries(results) }; loaded = true;
      const settingsForm = $('#analyticsSettingsForm');
      for (const [key,value] of Object.entries(data.settings)) if (field(settingsForm,key)) set(settingsForm,key,key.endsWith('_cents') ? Number(value)/100 : value);
      if (!val(settingsForm,'fuel_price_as_of')) set(settingsForm,'fuel_price_as_of',businessDay());
      populateOptions();
      for (const f of Object.values(forms)) if (!val(f,'id')) defaults(f);
      render();
    } catch (error) { if (ticket === generation) fail(error); }
  }
  async function saveForm(event) {
    event.preventDefault();
    const form = event.currentTarget, tableName = form.dataset.table;
    if (!loaded) return;
    const buttons = [...form.querySelectorAll('button')]; buttons.forEach((b) => b.disabled=true);
    try {
      const formData = new FormData(form);
      const unitIds = formData.getAll('inventory_unit_ids');
      const values = Object.fromEntries(formData); const id = values.id; delete values.id; delete values.inventory_unit_ids;
      for (const [key,value] of Object.entries(values)) {
        if (key.endsWith('_cents')) values[key] = cents(value,key==='actual_fuel_cost_cents');
        if (['customer_id','inventory_unit_id','serial_number','notes'].includes(key)) values[key] = value.trim() || null;
      }
      if (tableName==='service_operations') {
        values.round_trip = values.round_trip==='true';
        for (const k of ['distance_miles','average_mpg','fuel_price_per_gallon']) values[k]=Number(values[k]);
        operationCost(values);
        if (values.status==='completed' && values.performed_on>businessDay()) throw new Error('A completed operation cannot have a future date.');
      }
      if (tableName==='inventory_units') {
        if (values.status!=='installed') values.customer_id=null;
        if (values.status==='installed' && !values.customer_id) throw new Error('Choose the customer for an installed unit.');
      }
      const result = tableName === 'service_operations'
        ? await db.rpc('save_service_operation',{p_operation:{...values,...(id ? {id} : {})},p_unit_ids:unitIds})
        : id ? await db.from(tableName).update(values).eq('id',id).select('id').single() : await db.from(tableName).insert(values).select('id').single();
      if (result.error) throw result.error;
      form.reset(); defaults(form); await load(); toast('Business record saved.','success');
    } catch (error) { fail(error); }
    finally { buttons.forEach((b) => b.disabled=false); }
  }
  for (const form of Object.values(forms)) {
    form.addEventListener('submit',saveForm);
    form.addEventListener('reset',() => { set(form,'id',''); setTimeout(() => { if (!val(form,'id')) defaults(form); },0); });
  }
  $('#analyticsSettingsForm').addEventListener('submit',async (event) => {
    event.preventDefault(); const form = event.currentTarget;
    try {
      const values = Object.fromEntries(new FormData(form));
      for (const [key,value] of Object.entries(values)) if (key.endsWith('_cents')) values[key]=cents(value);
      for (const key of ['average_mpg','fuel_price_per_gallon','forecast_fee_percent']) values[key]=Number(values[key]);
      const { error }=await db.from('business_settings').update(values).eq('id',true).select('id').single();
      if (error) throw error;
      await load(); toast('Headquarters and business settings saved.','success');
    } catch (error) { fail(error); }
  });
  forms.service_operations.addEventListener('input',estimate);
  $('#analyticsOperationUnits').addEventListener('change',updateUnitCount);
  function invalidateRoute() {
    if (val(forms.service_operations,'mileage_source') !== 'manual') set(forms.service_operations,'distance_miles','');
    set(forms.service_operations,'mileage_source','manual'); estimate();
  }
  for (const name of ['origin_address','destination_address','round_trip']) field(forms.service_operations,name).addEventListener('input',invalidateRoute);
  field(forms.service_operations,'distance_miles').addEventListener('input',() => set(forms.service_operations,'mileage_source','manual'));
  field(forms.service_operations,'customer_id').addEventListener('change',() => {
    const customer=customers.find((c) => c.id===val(forms.service_operations,'customer_id'));
    if (customer) set(forms.service_operations,'destination_address',[customer.address_line1,customer.address_line2,customer.city,customer.region,customer.postal_code].filter(Boolean).join(', '));
    invalidateRoute();
  });
  $('#analyticsUseHeadquarters').addEventListener('click',() => {
    set(forms.service_operations,'origin_address',data.settings?.headquarters_address || '');
    invalidateRoute();
    if (!data.settings?.headquarters_address) toast('Save a headquarters address in business settings first.','warning');
  });
  $('#analyticsRoute').addEventListener('click',async (event) => {
    event.currentTarget.disabled=true;
    const button=event.currentTarget;
    try {
      const form=forms.service_operations;
      const origin=val(form,'origin_address'), destination=val(form,'destination_address'), roundTrip=val(form,'round_trip')==='true';
      if (!origin.trim()) throw new Error('Enter an origin address, or choose Use saved headquarters.');
      const result=await invoke('admin-estimate-trip',{origin,destination,roundTrip});
      if (result.requiresAddressConfirmation && !window.confirm(`The map provider found matching house numbers, streets and ZIPs, but has lower confidence in the address labels. Confirm these locations before using the distance:\n\nOrigin: ${result.matchedOrigin}\nDestination: ${result.matchedDestination}\n\nUse these matched locations?`)) return;
      if (val(form,'origin_address')!==origin || val(form,'destination_address')!==destination || (val(form,'round_trip')==='true')!==roundTrip) throw new Error('Trip addresses or trip type changed during lookup. Calculate the route again.');
      set(form,'distance_miles',result.totalMiles); set(form,'origin_address',result.origin); set(form,'mileage_source',result.source); estimate();
      if (result.matchedOrigin && result.matchedDestination) $('#analyticsTripEstimate').textContent += ` Matched addresses: ${result.matchedOrigin} → ${result.matchedDestination}.`;
      toast(`Total driving miles calculated with ${result.source === 'geoapify' ? 'Geoapify' : 'Google Maps'}.`,'success');
    } catch (error) { fail(error); }
    finally { button.disabled=false; }
  });
  root.addEventListener('click',(event) => {
    const button=event.target.closest('[data-edit-table]'); if (!button) return;
    const key={inventory_units:'inventory',service_operations:'operations',business_entries:'entries',business_debts:'debts'}[button.dataset.editTable];
    const record=data[key]?.find((r) => r.id===button.dataset.id); if (record) fill(forms[button.dataset.editTable],record);
  });
  $('#analyticsFrom').addEventListener('change',render); $('#analyticsTo').addEventListener('change',render);
  $('#analyticsTo').value=businessDay();
  $('#analyticsAllTime').addEventListener('click',() => { $('#analyticsFrom').value='';$('#analyticsTo').value=businessDay();render(); });
  $('#analyticsRefresh').addEventListener('click',() => load());
  $('#analyticsExport').addEventListener('click',() => {
    if (!loaded) return;
    const from=$('#analyticsFrom').value || '1900-01-01', to=$('#analyticsTo').value || businessDay();
    const rows=buildLedger(data).filter((r) => r.date>=from && r.date<=to && r.date<=businessDay());
    const url=URL.createObjectURL(new Blob(['\uFEFF'+csvExport(rows)],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`polar-pals-ledger-${to}.csv`;a.click();setTimeout(() => URL.revokeObjectURL(url),1000);
  });
  $('#analyticsStopSync').addEventListener('click',() => { stop=true; });
  $('#analyticsSync').addEventListener('click',async () => {
    if (!loaded || running) return;
    running=true;stop=false;$('#analyticsSync').disabled=true;$('#analyticsStopSync').hidden=false;
    const ticket=generation;
    const warnings=new Set();let count=0;
    try {
      for (const customer of customers.filter((c) => c.stripe_customer_id)) {
        if (stop) break;
        // Resume interrupted imports; start a new full refresh after completed ones.
        const saved=data.syncState.find((s) => s.user_id===customer.id);
        let restart=saved?.phase==='done', done=false;
        while (!done && !stop) {
          $('#analyticsStatus').textContent=`Importing Stripe history for ${customer.full_name || customer.email}. ${count} objects processed. You may stop and resume.`;
          const response=await invoke('admin-sync-analytics',{customerId:customer.id,restart});
          restart=false;done=response.done;count+=response.processed||0;
          for (const warning of response.warnings||[]) warnings.add(warning);
        }
      }
      if (ticket!==generation || stop) { if(ticket===generation) await load(); return; }
      await load(); toast(warnings.size ? [...warnings].join(' ') : 'Stripe analytics history updated.','success');
    } catch (error) { fail(error); await load(); }
    finally { running=false;$('#analyticsSync').disabled=false;$('#analyticsStopSync').hidden=true; }
  });
  return { load, reset() { generation++;stop=true;loaded=false;data={};customers=[];for(const f of Object.values(forms)) f.reset();$('#analyticsSettingsForm').reset();for(const id of ['analyticsMetrics','analyticsChart','analyticsChartTable','analyticsForecast','analyticsRetention','analyticsBreakdown','analyticsReasons','analyticsInventoryList','analyticsOperationsList','analyticsEntriesList','analyticsDebtsList','analyticsCoverage']) $('#'+id).innerHTML='';$('#analyticsStatus').textContent='Sign in to view business analytics.'; } };
}
