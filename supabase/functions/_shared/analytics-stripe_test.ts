import type Stripe from 'npm:stripe@16.12.0';
import { chargeFacts, monthlySubscriptionAmount, subscriptionFact } from './analytics-stripe.ts';
function equal(a: unknown,b:unknown) { if(JSON.stringify(a)!==JSON.stringify(b)) throw Error(`Expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
function assert(v:unknown){if(!v) throw Error('Assertion failed');}
const subscription={id:'sub1',status:'active',currency:'usd',livemode:true,start_date:1700000000,created:1690000000,ended_at:null,canceled_at:null,cancel_at:null,cancel_at_period_end:true,current_period_end:1800000000,items:{data:[{quantity:2,price:{unit_amount:6000,billing_scheme:'per_unit',recurring:{interval:'month',interval_count:1,usage_type:'licensed'}}}]}} as unknown as Stripe.Subscription;
Deno.test('MRR uses quantity and billing interval, and preserves real start/end dates',()=>{
 equal(monthlySubscriptionAmount(subscription),12000);
 const yearly=structuredClone(subscription);yearly.items.data[0].price.recurring!.interval='year';equal(monthlySubscriptionAmount(yearly),1000);
 const fact=subscriptionFact(subscription,'u1');equal(fact.started_at,'2023-11-14T22:13:20.000Z');equal(fact.scheduled_end_at,'2027-01-15T08:00:00.000Z');
});
Deno.test('unsupported pricing and currencies fail instead of fabricating MRR',()=>{
 const invalid=structuredClone(subscription);invalid.items.data[0].price.unit_amount=null;
 for(const s of [invalid,{...subscription,currency:'eur'}]){let failed=false;try{subscriptionFact(s,'u1');}catch{failed=true;}assert(failed);}
});
const charge={id:'ch1',customer:'cus1',currency:'usd',livemode:true,paid:true,captured:true,status:'succeeded',amount:10000,amount_captured:8000,created:1700000000,balance_transaction:{id:'txn1',currency:'usd',fee:262,created:1700000000}} as unknown as Stripe.Charge;
const refund={id:'re1',amount:2000,created:1700100000,status:'succeeded',balance_transaction:{id:'txn2',currency:'usd',fee:-20,created:1700100000}} as unknown as Stripe.Refund;
Deno.test('cash facts use captured amount and dated refunds, including fee reversals',()=>{
 const facts=chargeFacts(charge,[refund,{...refund,id:'pending',status:'pending'}],'u1');
 equal(facts.map((f)=>[f.source_id,f.amount_cents]),[['payment:ch1',8000],['fee:txn1',262],['refund:re1',2000],['fee:txn2',-20]]);
 equal(facts[0].occurred_at,'2023-11-14T22:13:20.000Z');
 equal(chargeFacts({...charge,captured:false},[],'u1'),[]);
});
Deno.test('missing expanded processing fees do not silently report false zero costs',()=>{
 let failed=false;try{chargeFacts({...charge,balance_transaction:'txn1'},[],'u1');}catch{failed=true;}assert(failed);
});
