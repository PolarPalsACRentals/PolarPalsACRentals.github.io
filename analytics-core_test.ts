import { operationCost, buildLedger, summarize, monthlySeries, retentionStats, forecast, csvExport, businessDay } from './analytics-core.js';
function equal(actual: unknown, expected: unknown) { if (JSON.stringify(actual)!==JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}; got ${JSON.stringify(actual)}`); }
function assert(value: unknown) { if(!value) throw Error('Assertion failed'); }
const operation = { id:'op1', operation_type:'installation', status:'completed', performed_on:'2026-01-02', distance_miles:100, average_mpg:25, fuel_price_per_gallon:3.25, round_trip:true, labor_cost_cents:2000, supplies_cost_cents:500, tolls_cost_cents:100 };
Deno.test('total round-trip miles are not doubled; actual fuel overrides the estimate', () => {
  equal(operationCost(operation), { fuel:1300, estimatedFuel:1300, gallons:4, total:3900, fuelIsEstimate:true });
  equal(operationCost({...operation,actual_fuel_cost_cents:0}).total,2600);
  equal(operationCost({...operation,actual_fuel_cost_cents:1700}).total,4300);
  let failed=false;try{operationCost({...operation,average_mpg:0});}catch{failed=true;}assert(failed);
});
Deno.test('cash ledger counts units once, excludes plans/test payments, and separates financing', () => {
  const data={
    events:[{source_id:'p',event_type:'payment',occurred_at:'2026-01-03T12:00:00Z',amount_cents:10000,livemode:true},{source_id:'r',event_type:'refund',occurred_at:'2026-01-04T12:00:00Z',amount_cents:1000,livemode:true},{source_id:'f',event_type:'fee',occurred_at:'2026-01-03T12:00:00Z',amount_cents:300,livemode:true},{source_id:'test',event_type:'payment',occurred_at:'2026-01-03T12:00:00Z',amount_cents:99999,livemode:false}],
    inventory:[{id:'u',asset_tag:'AC1',purchased_on:'2026-01-01',purchase_price_cents:20000,status:'retired'}],operations:[operation,{...operation,id:'planned',status:'planned'}],
    entries:[{id:'e',occurred_on:'2026-01-01',entry_type:'expense',category:'rent',description:'Rent',amount_cents:1000},{id:'fund',occurred_on:'2026-01-01',entry_type:'owner_funding',amount_cents:30000},{id:'loan',occurred_on:'2026-01-01',entry_type:'loan_proceeds',amount_cents:10000},{id:'principal',occurred_on:'2026-01-02',entry_type:'loan_principal_payment',amount_cents:5000}]
  };
  const ledger=buildLedger(data), totals=summarize(ledger);
  equal(totals.revenue,9000);equal(totals.expenses,25200);equal(totals.profit,-16200);equal(totals.cashMovement,18800);equal(totals.estimatedFuel,1300);
  equal(monthlySeries(ledger,'2026-01-01','2026-02-28').map((m: {profit:number})=>m.profit),[-16200,0]);
});
Deno.test('refund fee credits decrease expenses and charts carry earlier cumulative losses', () => {
  const rows=[{id:'a',date:'2025-12-20',kind:'expense',amount:10000},{id:'b',date:'2026-01-20',kind:'revenue',amount:2000},{id:'c',date:'2026-01-20',kind:'expense',amount:-100}];
  const series=monthlySeries(rows,'2026-01-01','2026-01-31');equal(series[0].profit,2100);equal(series[0].cumulative,-7900);
});
const sub = (id:string,days:number,ended:boolean) => ({stripe_subscription_id:id,user_id:id,started_at:'2026-01-01T00:00:00Z',ended_at:ended?new Date(Date.UTC(2026,0,1)+days*86400000).toISOString():null,status:ended?'canceled':'active',livemode:true,monthly_amount_cents:10000});
Deno.test('retention censors active subscriptions and uses actual customer request dates', () => {
  const a=sub('a',10,true),b=sub('b',20,true),c=sub('c',0,false);
  const stats=retentionStats([a,b,c],new Date('2026-02-10T00:00:00Z'),[{user_id:'a',status:'completed',created_at:'2026-01-06T00:00:00Z'}]);
  equal(stats.meanCompletedDays,15);equal(stats.meanOngoingDays,40);equal(stats.medianSurvivalDays,20);equal(stats.meanRequestDays,5);assert(Math.abs(stats.retention30!-1/3)<1e-10);
  equal(retentionStats([c],new Date('2026-02-10T00:00:00Z')).medianSurvivalDays,null);
  equal(retentionStats([],new Date()).retention90,null);
  equal(retentionStats([a,b],new Date('2026-02-10T00:00:00Z')).retention30,0);
});
Deno.test('future starts and failed incomplete subscriptions do not inflate retention', () => {
  const sample=[{...sub('future',0,false),started_at:'2027-01-01T00:00:00Z'},{...sub('expired',0,true),status:'incomplete_expired'}];
  equal(retentionStats(sample,new Date('2026-02-01T00:00:00Z')).sampleSize,0);
});
Deno.test('forecast distinguishes loss from debt, excludes overdue/test MRR and includes expected costs', () => {
  const data={settings:{monthly_overhead_cents:1000,forecast_monthly_trip_cost_cents:1000,forecast_monthly_inventory_cents:1000,forecast_fee_percent:10},debts:[{balance_cents:50000,monthly_payment_cents:2000}],subscriptions:[sub('live',0,false),{...sub('past_due',0,false),status:'past_due'},{...sub('test',0,false),livemode:false}]};
  const result=forecast(data,-12000,new Date('2026-02-01T00:00:00Z'));
  equal(result.mrr,10000);equal(result.runRate,6000);equal(result.afterDebtPayments,4000);equal(result.breakEvenMonths,2);equal(result.deficit,12000);equal(result.debt,50000);
  equal(forecast({...data,subscriptions:[]},-12000,new Date('2026-02-01')).breakEvenMonths,null);
});
Deno.test('known scheduled cancellations stop projected revenue and can prevent recovery', () => {
  const data={settings:{monthly_overhead_cents:5000},subscriptions:[{...sub('live',0,false),scheduled_end_at:'2026-02-02T00:00:00Z'}]};
  const result=forecast(data,-10000,new Date('2026-02-01T00:00:00Z'));equal(result.breakEvenMonths,null);equal(result.points[1].revenue,0);
  equal(forecast(data,-10000,new Date('2026-02-03T00:00:00Z')).mrr,0);
});
Deno.test('CSV escapes free text spreadsheet formulas and business dates follow Eastern time', () => {
  const csv=csvExport([{date:'2026-01-01',source:'manual',category:'=IMPORT',kind:'expense',description:'@SUM(1)',amount:100,id:'a',estimated:false}]);
  const negative=csvExport([{date:'2026-01-01',source:'stripe',category:'refund',kind:'revenue',description:'refund',amount:-1000,id:'r',estimated:false}]);
  assert(negative.includes('"-10"'));
  assert(csv.includes("'@SUM(1)"));assert(csv.includes("'=IMPORT"));equal(businessDay('2026-01-01T02:00:00Z'),'2025-12-31');
});
