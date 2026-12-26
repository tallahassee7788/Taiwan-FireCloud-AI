import assert from 'node:assert/strict';
import fs from 'node:fs';
import {supplementOffshore} from '../backend/weather/preview_offshore_gap.mjs';
import {rememberNativeGrid} from '../backend/weather/preview_offshore_plan.mjs';
import {dailyPathCohorts} from '../backend/weather/preview_daily_paths.mjs';
import {cachedSolarScreen,coreIndependentGaps} from '../backend/weather/preview_path_lookup.mjs';
import {offshoreEvents} from '../backend/preview-worker/offshore-refresh.mjs';
import {preferredModels,fields} from '../backend/weather/preview_model.mjs';

// Real cached native geometry, actual per-model acquisition stamps and
// recorded valid-hour availability. Neutral weather values and future
// refreshes below are simulation only, not new forecasts or live acceptance.
const f=JSON.parse(fs.readFileSync(new URL('./fixtures/offshore-20261226-native.json',import.meta.url)));
const H=3600000,time=Array.from({length:f.hours},(_,i)=>new Date(Date.parse(f.firstHour+'+08:00')+8*H+i*H).toISOString().slice(0,16));
const cloud={cloud_cover_low:2,cloud_cover_mid:80,cloud_cover_high:25,visibility:19000,precipitation:0,relative_humidity_2m:80};
const expand=s=>({...s,records:s.records.map(([lat,lon,...models])=>({lat,lon,models:Object.fromEntries(models.flatMap((r,i)=>r?[[preferredModels[i],{latitude:r[0],longitude:r[1],utc_offset_seconds:r[2],v50FetchedAt:r[3],hourly:{time,...Object.fromEntries(fields.map(k=>[k,time.map(()=>cloud[k])]))}}]]:[]))}))});
const before=expand(f.before),after=expand(f.after),baseAtIncident=expand(f.baseAtIncident),baseLater=expand(f.baseLater),t=after.lastAttemptAt;
const known=new Map([...before.records,...after.records].map(r=>[r.lat+','+r.lon,r]));
function actualAudit(base,off,at,events){
 const cache={fetchedAt:Math.max(base.fetchedAt,off.fetchedAt),records:[...base.records,...off.records]};
 return {full:events.filter(e=>{const p=cachedSolarScreen(cache,e,{now:at}).tiers.core300;return p.independentCoverage===1&&Number.isFinite(p.transmission);}).length,missing:events.reduce((n,e)=>n+coreIndependentGaps(cache,e,{now:at}).length,0)};
}
const baseline=actualAudit(baseAtIncident,after,t,dailyPathCohorts(t).following);
assert.deepEqual(baseline,{full:28,missing:89});
assert.equal(actualAudit(baseAtIncident,after,t,dailyPathCohorts(t).primary).full,74);
assert.equal(before.records.length,136);assert.equal(after.records.length,81);

// Test both the historical failure and deployment starting from the 81-row
// cache that had already lost 56 points. Every replay request must be at a
// known observed native grid; unknown locations get no invented provider row.
async function cycle(base,prior,at){
 let reserved=0,requests=0,unknown=0;
 const mock=async url=>{
  requests++;
  const q=new URL(url).searchParams,m=q.get('models');
  return Response.json(q.get('latitude').split(',').map((lat,i)=>{
   const key=Number(lat)+','+Number(q.get('longitude').split(',')[i]),row=known.get(key)?.models[m];
   if(!row){unknown++;return {};}
   const {v50FetchedAt,...payload}=row; // provider simulation, not live data or a retained timestamp
   return payload;
  }));
 };
 const r=await supplementOffshore(base,null,offshoreEvents(at),{now:at,previous:prior,includeDaily:true,fetcher:mock,reserve:async n=>{reserved+=n;return true;}});
 assert(requests>0);
 assert.equal(unknown,0,'Use recorded native geometry; no invented successful requests');
 assert.equal(reserved,r.points.length*4);assert(reserved<=320&&r.points.length<=80);
 assert(r.supplemental.records.length<=160&&r.supplemental.nativeGridHints.length<=160);
 assert.equal(r.daily.withoutGaps,74);assert.equal(r.daily.following.withoutGaps,74);
 assert(r.paths.every(p=>p.independentCoverage===1&&Number.isFinite(p.transmission)),'Keep eight legacy regression paths too');
 assert.equal(r.supplemental.lastAttemptAt,at);
 assert.equal(r.daily.continuity.nextAllowedAt,at+6*H);
 assert.equal(r.daily.continuity.at,at+6*H+1000);
 assert.equal(r.daily.continuity.primary.withoutGaps,74);
 assert.equal(r.daily.continuity.status,'projected-coverage-risk'); // known 80-point capacity shortfall: never a false success
 assert.notEqual(r.status,'sample-coverage-pass');
 for(const hint of r.supplemental.nativeGridHints)for(const row of Object.values(hint.models)){
  assert(!('hourly' in row)&&!('v50FetchedAt' in row),'Geometry hints cannot provide weather');
  assert(row.observedAt<=at);
 }
 assert.equal(r.daily.requestedByTier.auxiliary500,0);assert.equal(r.daily.requestedByTier.extended800,0);
 assert((await supplementOffshore(base,null,offshoreEvents(at+H),{now:at+H,previous:r.supplemental,includeDaily:true,reserve:()=>{throw Error('cooldown reservation');},fetcher:()=>{throw Error('cooldown fetch');}})).status==='cooldown-or-not-due');
 return r;
}
const incident=await cycle(baseAtIncident,before,t);
assert.equal(incident.daily.following.tiers.core300.missingSamples,0);
const futureBase=at=>({...baseLater,fetchedAt:at,records:baseLater.records.map(p=>({...p,models:Object.fromEntries(Object.entries(p.models).map(([m,r])=>[m,{...r,v50FetchedAt:at}]))}))});
let prior=after;
for(let i=1;i<=2;i++){
 const at=t+i*6*H+i*1000;
 const r=await cycle(futureBase(at),prior,at);prior=r.supplemental;
 console.log('Native geometry replay (simulated collection, not live) PASS',JSON.stringify({at:new Date(at).toISOString(),primary:r.daily.withoutGaps,following:r.daily.following.withoutGaps,projectedPrimary:r.daily.continuity.primary.withoutGaps,projectedFollowing:r.daily.continuity.following.withoutGaps,projectedGaps:r.daily.continuity.following.missingSamples,status:r.status,rows:r.supplemental.records.length,reserved:r.points.length*4}));
}
// A historical geometry record is not a forecast and is not admissible by
// the independent path lookup even if put into the records field accidentally.
const hints=rememberNativeGrid(after,null,t+6*H);
assert(hints.length>after.records.length);
const e=dailyPathCohorts(t).following[0];
assert(coreIndependentGaps({fetchedAt:t,records:hints},e,{now:t}).length>0);
console.log('Historical incident native geometry replay PASS: observed 28/74, simulated recovery 74/74, strict expiry risk remains');
