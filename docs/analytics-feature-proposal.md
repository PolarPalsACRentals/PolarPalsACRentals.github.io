# Polar Pals Business Analytics Feature Proposal

Polar Pals needs to know whether rental income covers equipment, service trips and other operating costs, and which customers and units generate a return. The first release establishes an inventory register, an operations log and a cash ledger. The next priorities should improve data completeness and measure profit by customer and unit before adding more elaborate predictions.

## Current implementation

The admin dashboard stores the headquarters address, vehicle MPG, current fuel price and its verification date. A trip can use a customer's saved address or a supplier address. Address lookup supports Geoapify with a free account and no credit card, or Google Routes. Both include outbound and return driving legs; manual total mileage remains available. Saved operations preserve the address, mileage, MPG and fuel price used for that operation.

The inventory register stores an asset tag, model, serial number, purchase date, price paid, condition/status and current customer assignment. Purchase costs enter cash expenses once. Trip logs support purchase pickups, installations, maintenance, replacements and retrievals, with planned, completed and cancelled states. Completed trips include fuel, paid labor, parts and tolls. Estimated fuel remains visible until an actual cost is entered.

Reports show collected revenue after refunds, expenses, cash profit/loss, cash margin, lifetime unrecovered costs, outstanding debt balances, base monthly recurring revenue, and cash movement including financing. Monthly charts and CSV exports share the same ledger. Owner contributions, loan proceeds, principal repayments and owner draws affect cash movement without becoming operating revenue or expense.

An admin-triggered Stripe import reads all pages of linked customers' captured payments, successful refunds, processing fees and rental subscriptions. Imports are resumable and use stable Stripe IDs to prevent duplicate cash events. Test-mode data is excluded. Import coverage and warnings show when a report is incomplete or requires a dispute adjustment.

Retention includes completed subscription length, current subscription age, time to a cancellation request, previous-month subscription churn, and 30/90/180-day survival estimates. Active subscriptions are censored rather than counted as completed lifetimes. No individual customer is assigned an invented cancellation date.

## Proposed priorities

| Priority | Feature | Business decision supported | Needed data and acceptance test |
| --- | --- | --- | --- |
| Next | Customer and unit payback | Which customers or units have recovered acquisition and service costs? | Link every install, swap and retrieval to a dated assignment history. Show collected rent less allocated fees, equipment cost and operations without allocating the same cost twice. |
| Next | Automatic Stripe analytics updates | Can the owner trust that today's report includes the latest payment or cancellation? | Extend signed webhooks for charges, refunds, disputes and subscription changes, with idempotent writes and a reconciliation job. Replaying or receiving events out of order must not change totals incorrectly. |
| Next | Receipt capture and audit trail | Can an expense be verified and a correction explained? | Private receipt uploads, vendor and payment references, created/changed-by fields, and revision history. Restrict all reads to admins and test sign-out/session expiry. |
| Next | Stock alerts and maintenance due dates | How many ready-to-install units are available next week? | Minimum stock, scheduled jobs, unit inspections and maintenance intervals. Count available units separately from installed, reserved and out-for-repair stock. |
| Next | Routing quota and route history | Is address lookup dependable within the chosen budget? | Track calls and failures, show the service configuration state, and add provider-compatible caching only where permitted. Keep odometer mileage available for routes that differ from the estimate. |
| Later | Route batching and service zones | Can several visits share one trip? | Multi-stop itineraries and allocation rules. A 60-mile route must contribute 60 total miles across jobs, never 60 miles per job. Show travel cost before accepting distant installations. |
| Later | Repair versus replace recommendation | When does another repair cost more than a replacement? | Unit age, repair history, replacement price, downtime and expected remaining rental income. Show the assumptions and comparison rather than automatically retiring equipment. |
| Later | Forecast scenarios and seasonality | What changes if cancellations rise, fuel costs increase or more units are bought? | Editable customer growth, churn, seasonal demand, discounts and planned capex. Compare conservative, baseline and growth scenarios; backtest against actual months. |
| Later | Cash runway and debt payoff | How long can the business meet bills, and when can a loan be repaid? | Verified opening bank balance, reconciled cash entries, interest rates, amortization and tax obligations. Separate unrestricted cash, deposits, customer tax collections and debt principal. |
| Later | Cohort retention and cancellation themes | Which installation months, service areas or acquisition channels retain customers? | Cohort start date, source, geography and categorized cancellation reasons. Show sample sizes and suppress unsupported forecasts for small groups. |
| Later | Labor and vehicle ownership costs | Does rental pricing cover the owner's time and vehicle wear? | Distinguish paid labor from owner opportunity cost, and fuel from insurance, repairs, tires and depreciation. Provide a separate economic-profit view without mixing noncash estimates into cash profit. |
| Later | Fuel price updates | Can trip planning use a recent local price automatically? | Choose a regional fuel-price source with known coverage and terms. Record source, geography and timestamp; retain manual overrides and historical snapshots. |

## Financial definitions

**Fuel estimate:** total trip miles ÷ vehicle MPG × dollars per gallon. A 100-mile round trip at 25 MPG and $3.25/gallon costs an estimated $13 in fuel. The recorded mileage already contains the return journey and is not doubled again.

**Cash revenue:** successful captured Stripe payments plus manually entered non-Stripe revenue, less successful refunds. Collected sales taxes remain part of cash receipts; tax remittances must be entered separately. Credits that never move cash and unpaid invoices do not count as receipts.

**Cash expenses:** inventory purchase cost, completed operation costs, Stripe processing fees and manually entered operating expenses. Fuel may be estimated. Inventory is expensed when purchased for this management view; this is not a depreciation or taxable-income calculation.

**Cash profit:** cash revenue less cash expenses, excluding owner funding, borrowing, principal payments and owner draws. **Cash movement including financing** adds owner funding and loan proceeds, then subtracts principal payments and draws. Without an opening bank balance and reconciliation, neither metric is a bank balance.

**Unrecovered costs:** the positive amount by which lifetime cash expenses exceed lifetime revenue. **Outstanding debt:** the current lender balances entered by the owner. Debt and losses are different quantities and must not be added as if they were independent expenses.

**Cost recovery forecast:** start with lifetime cash profit and project active subscriptions at base recurring prices, less expected payment fees, overhead, travel and inventory purchases. Reduce revenue when a known scheduled cancellation takes effect. Report the first month the cumulative total becomes nonnegative, or that recovery is not projected within ten years. Discounts, additional churn, growth, taxes and inflation are not inferred. Debt payments are shown separately because principal is financing, not operating expense.

## Operating routine

1. Save headquarters, vehicle MPG, fuel price and monthly forecast assumptions.
2. Enter existing units with their original purchase dates and costs, along with other historical business expenses and opening financing entries.
3. Import Stripe history and review coverage for every linked customer. Sync again before relying on a current report.
4. Estimate a trip before accepting a job; record the completed operation after the visit. Update actual fuel and paid costs when known.
5. Maintain inventory assignments and verify debt balances after repayments.
6. Compare recorded cash results with bank/Stripe statements monthly, reviewing missing receipts, disputes, taxes and duplicate manual entries.

## References

- [Stripe captured charges](https://docs.stripe.com/api/charges/list?api-version=2024-06-20) and [refund history](https://docs.stripe.com/api/refunds/list?api-version=2024-06-20).
- [Stripe balance transaction fees](https://docs.stripe.com/api/balance_transactions/object?api-version=2024-06-20) and [subscription dates](https://docs.stripe.com/api/subscriptions/object?api-version=2024-06-20).
- [Geoapify geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/), [routing](https://apidocs.geoapify.com/docs/routing/) and [free commercial plan](https://www.geoapify.com/pricing/).
- [Google Routes address-based driving directions](https://developers.google.com/maps/documentation/routes/compute_route_directions), [pricing](https://developers.google.com/maps/billing-and-pricing/pricing), and [usage quotas](https://developers.google.com/maps/documentation/routes/usage-and-billing).
