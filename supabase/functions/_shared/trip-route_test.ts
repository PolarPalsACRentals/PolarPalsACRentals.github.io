import { drivingMiles, resolveTripOrigin } from './trip-route.ts';
function assert(v:unknown){if(!v)throw Error('Assertion failed');}
Deno.test('address-based round trips use both driving legs and convert meters to total miles',async()=>{
 const bodies:Record<string,unknown>[]=[];
 const fakeFetch=(async (_url: unknown,init:RequestInit)=>{
  bodies.push(JSON.parse(String(init.body)));
  return new Response(JSON.stringify({routes:[{distanceMeters:bodies.length===1?16093.44:19312.128}]}),{status:200});
 }) as typeof fetch;
 const miles=await drivingMiles('test','HQ address','Customer address',true,fakeFetch);
 assert(miles===22);
 assert(JSON.stringify(bodies.map((b)=>[b.origin,b.destination]))===JSON.stringify([[{address:'HQ address'},{address:'Customer address'}],[{address:'Customer address'},{address:'HQ address'}]]));
});
Deno.test('one-way trips call once; route failures never fall back to made-up straight-line distance',async()=>{
 let count=0;
 const one=(async()=>{count++;return new Response(JSON.stringify({routes:[{distanceMeters:1609.344}]}));}) as typeof fetch;
 assert(await drivingMiles('test','HQ','Customer',false,one)===1 && count===1);
 for(const response of [new Response('{}',{status:403}),new Response('{"routes":[]}')]){
  let failed=false;try{await drivingMiles('test','HQ','Customer',true,(async()=>response) as typeof fetch);}catch{failed=true;}assert(failed);
 }
});

Deno.test('explicit trip origins work independently of headquarters without changing the saved address',()=>{
 const headquarters='100 Main St, Richmond, VA 23220';
 assert(resolveTripOrigin('  200 Broad St, Richmond, VA 23220  ',headquarters)==='200 Broad St, Richmond, VA 23220');
 assert(resolveTripOrigin(undefined,headquarters)===headquarters);
 assert(resolveTripOrigin('Store address','')==='Store address');
 for(const invalid of ['', '   ', null, 123, 'x'.repeat(1001)]){
  let failed=false;try{resolveTripOrigin(invalid,headquarters);}catch{failed=true;}assert(failed);
 }
});
