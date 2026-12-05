import { geoapifyDrivingMiles } from './geoapify-route.ts';
function assert(v:unknown){if(!v)throw Error('Assertion failed');}
Deno.test('Geoapify uses address matches and includes the return leg in one multi-waypoint route',async()=>{
 const urls:URL[]=[];
 const fake=(async(input:URL)=>{
  const url=new URL(input);urls.push(url);
  if(url.pathname.includes('/geocode/'))return new Response(JSON.stringify({results:[{result_type:'building',rank:{confidence:1},lat:urls.length===1?37:38,lon:-77,formatted:'Matched address'}]}));
  return new Response(JSON.stringify({features:[{properties:{distance:16093.44,distance_units:'meters'}}]}));
 }) as typeof fetch;
 const result=await geoapifyDrivingMiles('test','HQ','Customer',true,fake);
 assert(result.totalMiles===10 && urls.length===3);
 assert(urls[2].searchParams.get('waypoints')==='37,-77|38,-77|37,-77');
 assert(result.matchedDestination==='Matched address');
});
Deno.test('Geoapify rejects approximate city matches and never leaks API keys from network failures',async()=>{
 let failed=false;
 const approximate=(async()=>new Response(JSON.stringify({results:[{result_type:'city',rank:{confidence:1},lat:37,lon:-77}]}))) as typeof fetch;
 try{await geoapifyDrivingMiles('secret-key','HQ','Customer',false,approximate);}catch{failed=true;}assert(failed);
 let message='';
 try{await geoapifyDrivingMiles('secret-key','HQ','Customer',false,(async()=>{throw new Error('https://example.com?apiKey=secret-key');}) as typeof fetch);}catch(e){message=(e as Error).message;}
 assert(message.length>0&&!message.includes('secret-key'));
});
Deno.test('rural county labels with exact house, street and ZIP allow explicit review',async()=>{
 const fake=(async(input:URL)=>{
  if(new URL(input).pathname.includes('/geocode/'))return new Response(JSON.stringify({results:[{
   result_type:'building',housenumber:'123',street:'A & B Drive',postcode:'23220',
   rank:{confidence:0.53},lat:37,lon:-77,formatted:'123 A & B Drive, Example County, VA 23220'
  }]}));
  return new Response(JSON.stringify({features:[{properties:{distance:1609.344,distance_units:'meters'}}]}));
 }) as typeof fetch;
 const result=await geoapifyDrivingMiles('test','123 A and B Dr, Example, VA 23220','123 A and B Dr, Example, VA 23220',true,fake);
 assert(result.requiresAddressConfirmation===true && result.totalMiles===1);
});
Deno.test('a different house or an uncertain different street is rejected with a specific address label',async()=>{
 for(const match of [
  {housenumber:'124',street:'A & B Drive',rank:{confidence:0.99}},
  {housenumber:'123',street:'Another Drive',rank:{confidence:0.53}},
  {housenumber:'123',street:'A & B Drive',postcode:'23221',rank:{confidence:0.99}}
 ]){
  const fake=(async()=>new Response(JSON.stringify({results:[{result_type:'building',postcode:'23220',lat:37,lon:-77,...match}]}))) as typeof fetch;
  let message='';try{await geoapifyDrivingMiles('test','123 A and B Dr, Example, VA 23220','Customer',false,fake);}catch(e){message=(e as Error).message;}
  assert(message.includes('headquarters'));
 }
});
