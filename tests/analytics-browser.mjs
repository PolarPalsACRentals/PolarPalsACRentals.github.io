import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(pathname==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/analytics.css"></head><body><main><section id="businessAnalytics" class="analytics-section"></section></main></body></html>');return;}
 const file=path.join(root,pathname);if(!file.startsWith(root)||!fs.existsSync(file)){res.statusCode=404;res.end();return;}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/plain');res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {}),args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);
 await page.evaluate(async()=>{
  const {initAnalytics}=await import('/analytics-admin.js');
  const day=new Date().toISOString().slice(0,10);
  const rows={
   business_settings:[{id:true,headquarters_address:'100 Main St, Richmond VA',vehicle_name:'Van',average_mpg:25,fuel_price_per_gallon:3.25,fuel_price_as_of:day,monthly_overhead_cents:10000,forecast_monthly_trip_cost_cents:1000,forecast_monthly_inventory_cents:0,forecast_fee_percent:3}],
   inventory_units:[{id:'unit1',asset_tag:'AC-001',model:'Test A/C',purchased_on:'2026-01-01',purchase_price_cents:20000,status:'available',customer_id:null},{id:'unit2',asset_tag:'AC-002',model:'Second A/C',purchased_on:'2026-01-01',purchase_price_cents:15000,status:'available',customer_id:null}],
   service_operation_units:[{id:'link1',operation_id:'op1',inventory_unit_id:'unit1'}],
   service_operations:[{id:'op1',inventory_unit_id:'unit1',operation_type:'installation',status:'completed',performed_on:'2026-01-20',origin_address:'Old HQ',destination_address:'Customer',distance_miles:100,round_trip:true,mileage_source:'manual',average_mpg:20,fuel_price_per_gallon:2.5,actual_fuel_cost_cents:null,labor_cost_cents:1000,supplies_cost_cents:0,tolls_cost_cents:0}],
   business_entries:[],business_debts:[],analytics_financial_events:[{source_id:'payment:ch1',user_id:'c1',occurred_at:'2026-02-01T12:00:00Z',event_type:'payment',amount_cents:6000,livemode:true,stripe_object_id:'ch1'}],
   analytics_subscriptions:[{stripe_subscription_id:'sub1',user_id:'c1',status:'active',started_at:'2026-01-01T12:00:00Z',monthly_amount_cents:6000,livemode:true}],analytics_sync_state:[],service_cancellations:[],cancellation_requests:[]
  };
  window.dbRows=rows;window.toasts=[];
  const db={from(table){let filters=[],mutation=null,payload=null;
   const execute=()=>{
    const matches=r=>filters.every(([k,v])=>r[k]===v);
    if(mutation==='insert'){const item={...payload,id:'created-'+table};rows[table].push(item);return{data:item,error:null};}
    if(mutation==='update'){const item=rows[table].find(matches);if(!item)return{error:new Error('Missing row')};Object.assign(item,payload);return{data:item,error:null};}
    return{data:rows[table].filter(matches),error:null};
   };
   const chain={select(){return chain;},eq(k,v){filters.push([k,v]);return chain;},order(){return chain;},async range(a,b){const result=execute();return{...result,data:result.data.slice(a,b+1)};},update(v){mutation='update';payload=v;return chain;},insert(v){mutation='insert';payload=v;return chain;},async single(){const r=execute();return mutation?r:{data:r.data[0],error:null};},then(resolve,reject){return Promise.resolve(execute()).then(resolve,reject);}};return chain;
  },async rpc(name,{p_operation,p_unit_ids}){
    if(name!=='save_service_operation')throw Error('Unexpected RPC');
    let operation=rows.service_operations.find(o=>o.id===p_operation.id);
    if(operation)Object.assign(operation,p_operation);else{operation={...p_operation,id:'op2'};rows.service_operations.push(operation);}
    operation.inventory_unit_id=p_unit_ids[0]||null;
    rows.service_operation_units=rows.service_operation_units.filter(l=>l.operation_id!==operation.id);
    for(const id of new Set(p_unit_ids))rows.service_operation_units.push({id:operation.id+id,operation_id:operation.id,inventory_unit_id:id});
    return{data:operation.id,error:null};
  },functions:{async invoke(name,{body}){
   if(name==='admin-estimate-trip'){window.lastRouteRequest=body;return{data:{totalMiles:22,source:'geoapify',requiresAddressConfirmation:true,origin:body.origin || '100 Main St, Richmond VA',matchedOrigin:body.origin || '100 Main St, Richmond VA',matchedDestination:'200 Main St, Richmond VA'},error:null};}
   return{data:{done:true,processed:1},error:null};
  }}};
  window.analytics=initAnalytics(db,{toast:(...args)=>window.toasts.push(args)});
  await window.analytics.load([{id:'c1',full_name:'Customer',email:'customer@example.com',stripe_customer_id:'cus1',address_line1:'200 Main St',city:'Richmond',region:'VA',postal_code:'23220'}]);
 });

 if(!await page.locator('#analyticsMetrics').getByText('$60.00',{exact:true}).count())throw Error('Revenue not rendered');
 await page.locator('summary').filter({hasText:'A/C inventory'}).click();
 await page.locator('#analyticsInventoryList [data-id=unit1]').click();
 await page.waitForTimeout(50);
 if(await page.locator('#analyticsInventoryForm [name=purchased_on]').inputValue()!=='2026-01-01')throw Error('Editing overwrote purchase date');
 if(await page.locator('#analyticsInventoryForm [name=purchase_price_cents]').inputValue()!=='200.00')throw Error('Inventory cents not converted');
 await page.locator('#analyticsInventoryForm [name=model]').fill('Updated model');await page.locator('#analyticsInventoryForm button[type=submit]').click();
 await page.waitForFunction(()=>window.dbRows.inventory_units[0].model==='Updated model');
 await page.locator('summary').filter({hasText:'Trips and service'}).click();
 await page.locator('#analyticsOperationsList [data-edit-table]').click();await page.waitForTimeout(50);
 if(!await page.locator('[name=inventory_unit_ids][value=unit1]').isChecked())throw Error('Existing single-unit link was lost');
 if(await page.locator('#analyticsOperationsForm [name=average_mpg]').inputValue()!=='20')throw Error('Editing overwrote historical MPG');
 if(await page.locator('#analyticsOperationsForm [name=origin_address]').inputValue()!=='Old HQ')throw Error('Editing overwrote origin');
 await page.locator('#analyticsOperationsForm button[type=reset]').click();await page.waitForTimeout(50);
 await page.locator('#analyticsOperationsForm [name=customer_id]').selectOption('c1');
 if(!((await page.locator('#analyticsOperationsForm [name=destination_address]').inputValue()).includes('23220')))throw Error('Customer address not populated');
 await page.locator('#analyticsOperationsForm [name=origin_address]').fill('300 Broad St, Richmond, VA 23220');
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#analyticsRoute').click();
 await page.waitForFunction(()=>document.querySelector('#analyticsOperationsForm [name=distance_miles]').value==='22');
 if(!((await page.locator('#analyticsTripEstimate').textContent()).includes('$2.86')))throw Error('Fuel estimate incorrect');
 await page.locator('[name=inventory_unit_ids][value=unit1]').check();
 await page.locator('[name=inventory_unit_ids][value=unit2]').check();
 await page.locator('#analyticsOperationsForm [name=status]').selectOption('completed');await page.locator('#analyticsOperationsForm button[type=submit]').click();
 await page.waitForFunction(()=>window.dbRows.service_operations.length===2);
 const saved=await page.evaluate(()=>window.dbRows.service_operations[1]);if(saved.origin_address!=='300 Broad St, Richmond, VA 23220'||saved.distance_miles!==22||saved.mileage_source!=='geoapify'||saved.round_trip!==true)throw Error('Route snapshot not saved');
 const expenseCard=page.locator('#analyticsMetrics .admin-stat').filter({hasText:'Total expenses'});
 const originalExpenses=await expenseCard.textContent();
 if((await page.evaluate(()=>window.dbRows.service_operation_units.filter(l=>l.operation_id==='op2').length))!==2)throw Error('Multiple unit links not saved');
 if(!((await page.locator('#analyticsOperationsList').textContent()).includes('AC-001, AC-002')))throw Error('Trip list omitted unit tags');
 await page.locator('#analyticsOperationsList [data-id=op2]').click();await page.waitForTimeout(30);
 if(await page.locator('[name=inventory_unit_ids]:checked').count()!==2)throw Error('Editing lost multiple selections');
 await page.locator('[name=inventory_unit_ids][value=unit1]').uncheck();
 await page.locator('#analyticsOperationsForm button[type=submit]').click();
 await page.waitForFunction(()=>window.dbRows.service_operation_units.filter(l=>l.operation_id==='op2').length===1);
 await page.locator('#analyticsOperationsList [data-id=op2]').click();await page.waitForTimeout(30);
 await page.locator('[name=inventory_unit_ids][value=unit2]').uncheck();
 await page.locator('#analyticsOperationsForm button[type=submit]').click();
 await page.waitForFunction(()=>window.dbRows.service_operation_units.filter(l=>l.operation_id==='op2').length===0);
 if(await expenseCard.textContent()!==originalExpenses)throw Error('Unit selection changed trip expense totals');
 if((await page.evaluate(()=>window.dbRows.service_operations.length))!==2)throw Error('Unit editing duplicated the trip');
 if((await page.evaluate(()=>window.dbRows.business_settings[0].headquarters_address))!=='100 Main St, Richmond VA')throw Error('Custom origin overwrote headquarters');
 await page.locator('#analyticsOperationsForm [name=origin_address]').fill('Another origin');
 await page.locator('#analyticsUseHeadquarters').click();
 if(await page.locator('#analyticsOperationsForm [name=origin_address]').inputValue()!=='100 Main St, Richmond VA')throw Error('Headquarters shortcut failed');
 const downloadPromise=page.waitForEvent('download');await page.locator('#analyticsExport').click();const download=await downloadPromise;if(!download.suggestedFilename().endsWith('.csv'))throw Error('No CSV export');
 await page.locator('#analyticsSync').click();await page.waitForFunction(()=>!document.querySelector('#analyticsSync').disabled);
 fs.mkdirSync(path.join(root,'test-results'),{recursive:true});
 await page.screenshot({path:path.join(root,'test-results/analytics-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 if(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+3))throw Error('Mobile page overflows horizontally');
 await page.screenshot({path:path.join(root,'test-results/analytics-mobile.png'),fullPage:true});
 if(errors.length)throw Error('Browser errors: '+errors.join(';'));
 console.log('Browser checks passed: report rendering, saved inventory edits, preserved trip snapshots, customer addresses, Geoapify distance lookup, cost calculation, operation save, CSV download, Stripe sync, mobile layout.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
