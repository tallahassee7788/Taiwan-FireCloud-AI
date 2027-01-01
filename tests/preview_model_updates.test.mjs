import test from 'node:test';
import assert from 'node:assert/strict';
import {MODEL_DOMAINS,normalizePublication,planModelRefresh,fetchModelPublications,PREVIEW_RESERVED_LIMIT} from '../backend/weather/preview_model_updates.mjs';
import {fields,filterModelRowsAtAge} from '../backend/weather/preview_model.mjs';
import {collectPreview} from '../backend/weather/preview_cache.mjs';
import {refreshLocked} from '../backend/preview-worker/index.mjs';
const H=3600000,now=Date.parse('2026-12-18T12:30+08:00');
const raw=(init,available)=>({last_run_initialisation_time:init/1000,last_run_availability_time:available/1000,last_run_modification_time:available/1000});
const p=(a,b)=>normalizePublication(raw(a,b),now);
const old=p(now-12*H,now-8*H),fresh=p(now-6*H,now-H),latest=p(now-6*H,now-60000);
const meta=(e=old,g=old,g2=g)=>({ecmwf_ifs:e,ncep_gfs013:g,ncep_gfs025:g2});
const attempted={ecmwf_ifs:{ecmwf_ifs:old},gfs_seamless:{ncep_gfs013:old,ncep_gfs025:old}};
const previous={fetchedAt:now-7*H,lastAttemptAt:now-7*H,cooldownUntil:0,modelRunAttempts:attempted};
test('metadata is bounded and must settle for ten minutes',()=>{
 assert.equal(normalizePublication(raw(now+H,now),now),null);
 assert.equal(normalizePublication(raw(now-50*H,now-H),now),null);
 assert.equal(planModelRefresh(previous,meta(latest),now).decisions.ecmwf_ifs,'publication-settling');
 assert.deepEqual(planModelRefresh(previous,meta(p(now-6*H,now-600000)),now).models,['ecmwf_ifs']);
});
test('per-model generation, not wall-clock or changed availability, triggers a forecast request',()=>{
 assert.deepEqual(planModelRefresh(previous,meta(),now).models,[]);
 assert.deepEqual(planModelRefresh(previous,meta({...old,available:now-H}),now).models,[]);
 assert.deepEqual(planModelRefresh(previous,meta(fresh),now).models,['ecmwf_ifs']);
 assert.deepEqual(planModelRefresh(previous,meta(old,fresh,old),now).models,['gfs_seamless']);
 assert.deepEqual(planModelRefresh(previous,meta(fresh,fresh),now).models,['ecmwf_ifs','gfs_seamless']);
 assert.equal(planModelRefresh(previous,meta(null),now).decisions.ecmwf_ifs,'metadata-unavailable');
 assert.equal(planModelRefresh(previous,meta(p(now-24*H,now-20*H)),now).decisions.ecmwf_ifs,'metadata-regressed');
 assert.deepEqual(planModelRefresh({fetchedAt:now-7*H},meta(),now).models,[]);
 assert.deepEqual(planModelRefresh({fetchedAt:now-7*H},meta(fresh),now).models,['ecmwf_ifs']);
});
test('metadata HTTP 429 stops immediately; no forecast is fetched',async()=>{
 let calls=0;
 const r=await fetchModelPublications({now,fetcher:async url=>{calls++;assert.match(url,/\/data\/.*\/static\/meta\.json$/);return {status:429,headers:{get:()=> '120'}};}});
 assert.equal(calls,1);assert.equal(r.cooldownUntil,now+120000);assert.deepEqual(r.domains,{});
});
const grid=[[24,121],[24.1,121]];
const row=([lat,lon])=>({latitude:lat,longitude:lon,utc_offset_seconds:28800,hourly:{time:['2026-12-18T17:00'],...Object.fromEntries(fields.map(f=>[f,[f==='visibility'?20000:20]]))}});
const prior=(age=5*H)=>({...previous,fetchedAt:now-age,lastAttemptAt:now-age,records:grid.map(([lat,lon])=>({lat,lon,models:{ecmwf_ifs:row([lat,lon]),gfs_seamless:row([lat,lon])}}))});
const plan=planModelRefresh(previous,meta(fresh),now);
let calls=[];
const fetcher=async url=>{const q=new URL(url).searchParams;calls.push(q.get('models'));const lat=q.get('latitude').split(',').map(Number),lon=q.get('longitude').split(',').map(Number);const result=lat.map((l,i)=>row([l,lon[i]]));return {ok:true,status:200,json:async()=>result.length===1?result[0]:result};};
test('request only updated model and retain separately dated still-fresh auxiliary cache',async()=>{
 calls=[];const x=await collectPreview(grid,{previous:prior(),now,refreshIntervalMs:H,modelPlan:plan,fetcher});
 assert(calls.length>0&&calls.every(m=>m==='ecmwf_ifs'));
 assert.deepEqual(x.updatedModels,['ecmwf_ifs']);assert.equal(x.modelFetchedAt.ecmwf_ifs,now);assert.equal(x.modelFetchedAt.gfs_seamless,now-5*H);
 assert.equal(x.records[1].models.gfs_seamless.v50FetchedAt,now-5*H);
 assert.deepEqual(Object.keys(filterModelRowsAtAge(x.records[0].models,now+2*H,6*H)),['ecmwf_ifs']);
 assert.deepEqual(planModelRefresh(x,meta(fresh),now+H).models,[]);
});
test('old auxiliary discarded; partial new grid does not replace last good snapshot',async()=>{
 const x=await collectPreview(grid,{previous:prior(7*H),now,refreshIntervalMs:H,modelPlan:plan,fetcher});
 assert.equal(x.records[0].models.gfs_seamless,undefined);
 const old=prior(7*H);let n=0;
 const partial=await collectPreview(grid,{previous:old,now,refreshIntervalMs:H,modelPlan:plan,fetcher:async url=>++n===1?fetcher(url):({status:429,headers:{get:()=> '60'}})});
 assert.equal(partial.fetchedAt,old.fetchedAt);assert.deepEqual(partial.records,old.records);assert.equal(partial.cooldownUntil,now+60000);
 assert.equal(partial.modelRunAttempts.ecmwf_ifs.ecmwf_ifs.init,fresh.init);
});
test('retained model keeps per-row acquisition times and never refreshes stale rows by relabeling',async()=>{
 const old=prior(3*H);
 old.modelFetchedAt={gfs_seamless:now-3*H};
 old.records[0].models.gfs_seamless.v50FetchedAt=now-6*H;
 const retained=await collectPreview(grid,{previous:old,now,refreshIntervalMs:H,modelPlan:plan,fetcher});
 assert.equal(retained.records[0].models.gfs_seamless.v50FetchedAt,now-6*H);
 assert.equal(retained.records[1].models.gfs_seamless.v50FetchedAt,now-3*H);
 assert.equal(retained.modelFetchedAt.gfs_seamless,now-6*H);
 for(const invalid of [now-6*H-1,now+1,null]){
  old.records[0].models.gfs_seamless.v50FetchedAt=invalid;
  const result=await collectPreview(grid,{previous:old,now,refreshIntervalMs:H,modelPlan:plan,fetcher});
  assert(result.records.every(p=>!p.models.gfs_seamless));
  assert.equal(result.modelFetchedAt.gfs_seamless,undefined);
 }
});
test('unchanged model gate avoids quota reservation, forecast calls or data rewrite',async()=>{
 const writes=[],old=prior(7*H);
 const db={prepare(sql){return {bind(){return this},run:async()=>{writes.push(sql);return {meta:{changes:1}}},all:async()=>({meta:{size_after:1000}}),first:async()=>sql.includes('v50_quota')?{reserved:0}:{payload:JSON.stringify(old)}}}};
 const env={V50_CACHE:db,V50_REFRESH_ENABLED:'true',V50_SINGLE_PROVIDER:'true',V50_REFRESH_NOT_BEFORE:new Date(now-H).toISOString()};
 let calls=0;const x=await refreshLocked(env,grid,now,{metadata:async()=>({domains:meta(),status:{},cooldownUntil:0}),collect:async()=>{calls++;throw Error('must not call forecast')}});
 assert.equal(x.status,'no-eligible-model-update');assert.equal(calls,0);
 assert(!writes.some(s=>s.includes('INSERT INTO v50_quota')||s.includes('UPDATE v50_weather')));
 assert.equal(PREVIEW_RESERVED_LIMIT,3000);
});


test('live refresh lock enforces prospective offshore and baseline holds before provider forecast',async()=>{
 const {encodeSnapshot}=await import('../backend/preview-worker/compression.mjs');
 const tick=Date.parse('2027-01-02T02:30:37+08:00'),H=3600000;
 const previousInit=tick-12*H,latestInit=tick-6*H;
 const pub=(init)=>({init,available:init+H,modified:init+H});
 const older=pub(previousInit),newer=pub(latestInit);
 const previous={records:[],cooldownUntil:0,fetchedAt:tick-5*H,lastAttemptAt:tick-5*H,modelFetchedAt:{ecmwf_ifs:tick-5*H,gfs_seamless:tick-5*H},modelRunAttempts:{ecmwf_ifs:{ecmwf_ifs:older},gfs_seamless:{ncep_gfs013:older,ncep_gfs025:older}}};
 const c=await encodeSnapshot(JSON.stringify({lastAttemptAt:tick-4*H}));
 const checkpoint={data:c.data,original_bytes:c.originalBytes,compressed_bytes:c.compressedBytes,sha256:c.sha256};
 const points=Array.from({length:80},(_,i)=>[24+i*.001,121]);
 const metadata=domains=>async()=>({domains,status:{},cooldownUntil:0});
 const writes=[];
 const db={prepare(sql){let args=[];return {bind(...a){args=a;return this},run:async()=>{writes.push({sql,args});return {meta:{changes:1}}},all:async()=>({meta:{size_after:1000}}),first:async()=>sql.includes('v50_quota')?{reserved:2240}:sql.includes('v50_offshore_supplement')?checkpoint:{payload:JSON.stringify(previous)}}}};
 const env={V50_CACHE:db,V50_REFRESH_ENABLED:'true',V50_SCHEDULE_ENABLED:'true',V50_SINGLE_PROVIDER:'true',V50_REFRESH_NOT_BEFORE:new Date(tick-H).toISOString()};
 let calls=0;
 const x=await refreshLocked(env,points,tick,{metadata:metadata({ecmwf_ifs:older,ncep_gfs013:newer,ncep_gfs025:older}),collect:async()=>{calls++;throw Error('must not call')}});
 assert.equal(x.status,'quota-core-protected');assert.equal(x.providerForecastCalls,0);assert.equal(calls,0);assert(!writes.some(w=>w.sql.includes('INSERT INTO v50_quota')));
});
