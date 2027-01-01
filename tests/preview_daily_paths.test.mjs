import {allocateCoreBudget,remainingRenewalSlots} from "../backend/weather/preview_model_updates.mjs";
import assert from 'node:assert/strict';
import {dailyPaths,dailyPathCohorts,dailyTargets,compactTargets} from '../backend/weather/preview_daily_paths.mjs';
import {compareMotion} from '../backend/weather/preview_motion_comparison.mjs';
import {supplementOffshore} from '../backend/weather/preview_offshore_gap.mjs';
import {cachedSolarScreen,distanceKm} from '../backend/weather/preview_path_lookup.mjs';
import {offshoreEvents,alignOffshoreRenewal} from '../backend/preview-worker/offshore-refresh.mjs';
import {fields} from '../backend/weather/preview_model.mjs';
const H=3600000,now=Date.parse('2026-12-20T13:00:00+08:00');
const paths=dailyPaths(now);
assert.equal(paths.length,74);
assert.equal(new Set(paths.map(p=>p.lat+','+p.lon)).size,74);
const change=paths.find(p=>p.lat===24.1&&p.lon===120.45);
assert.equal(change.time,'2026-12-20T17:15');
assert(Math.abs(change.azimuth-244.61846)<.001);
assert(dailyPaths(now+6*H).every(e=>e.time.startsWith('2026-12-21T06:')&&e.azimuth<120));
assert(dailyPaths(Date.parse('2026-06-21T13:00+08:00')).every(e=>e.azimuth>280));
const cloud={cloud_cover_low:2,cloud_cover_mid:80,cloud_cover_high:25,visibility:19000,precipitation:0,relative_humidity_2m:80};
const time=Array.from({length:48},(_,i)=>new Date(now+(i+6)*H).toISOString().slice(0,16));
const row=(lat,lon)=>({latitude:lat,longitude:lon,utc_offset_seconds:28800,hourly:{time,...Object.fromEntries(fields.map(f=>[f,time.map(()=>cloud[f])]))}});
const snapshot={fetchedAt:now,records:paths.map(({lat,lon})=>({lat,lon,models:{ecmwf_ifs:row(lat,lon),gfs_seamless:row(lat,lon)}}))};
const pair=[{lat:24.1,lon:120},{lat:24.11,lon:120.05}];
const merged=compactTargets(pair,1);
assert.equal(merged.length,1);
assert(pair.every(p=>distanceKm(p,{lat:merged[0][0],lon:merged[0][1]})<=24));
assert(dailyTargets(snapshot,now,5).length<=5);
let calls=0,units=0,short=false;
const fetcher=async url=>{
 calls++;
 const q=new URL(url).searchParams;
 return Response.json(q.get('latitude').split(',').map((x,i)=>{
  const m=row(+x,+q.get('longitude').split(',')[i]);
  if(short)for(const k in m.hourly)m.hourly[k]=m.hourly[k].slice(0,36);
  return m;
 }));
};
const run=(t,previous,reserve=async n=>{units=n;return true})=>supplementOffshore(snapshot,null,offshoreEvents(t),{now:t,includeDaily:true,previous,fetcher,reserve});
assert.equal((await run(now,null,async()=>false)).status,'blocked-quota');
assert.equal(calls,0);
const first=await run(now,null);
assert.equal(first.status,'blocked-incomplete-coverage');
assert(first.daily.following.withoutGaps<74,'Primary alone must not pass both directions');
assert.equal(first.daily.paths,74);
assert(first.daily.requested>0&&first.points.length<=80&&units===first.points.length*4);
assert.equal(first.supplemental.records.length,first.points.length);
const combined={fetchedAt:now,records:[...snapshot.records,...first.supplemental.records]};
const full=paths.filter(e=>{const c=cachedSolarScreen(combined,e,{now}).tiers.core300;return c.independentCoverage===1&&Number.isFinite(c.transmission);});
assert.equal(full.length,74);
assert.equal(full.length,first.daily.withoutGaps);
const used=calls;
assert.equal((await run(now+H,first.supplemental)).status,'cooldown-or-not-due');
assert.equal(calls,used);
short=true;
const second=await run(now+7*H,first.supplemental);
assert.equal(second.daily.withoutGaps,74);assert.equal(second.status,'blocked-continuity-risk');
assert.equal(second.daily.continuity.status,'projected-coverage-risk','An old onshore fixture expires before the next permitted collection');
assert.equal(second.daily.continuity.nextAllowedAt,now+13*H);
assert.equal(second.daily.continuity.at,now+13*H+1000);
assert(second.daily.recent.withoutGaps>0);
assert.equal(second.daily.following.withoutGaps,74);
assert(second.points.length<=80&&units===second.points.length*4);
assert(second.supplemental.records.length>80&&second.supplemental.records.length<=160);
assert(second.supplemental.records.some(p=>p.models.ecmwf_ifs?.v50FetchedAt===now),'Fresh previous corridor must retain its original timestamp');
assert.equal(second.supplemental.fetchedAt,now+7*H);
assert(second.supplemental.records.some(p=>p.models.ecmwf_ifs?.v50FetchedAt===now+7*H));
const failed=await supplementOffshore(snapshot,null,offshoreEvents(now+7*H),{now:now+7*H,includeDaily:true,previous:first.supplemental,reserve:async()=>true,fetcher:async()=>new Response('',{status:429})});
assert.equal(failed.supplemental.fetchedAt,now);
assert(failed.supplemental.cooldownUntil>now+7*H);
assert.equal(failed.supplemental.records.length,first.supplemental.records.length);
assert(failed.daily.withoutGaps<74);assert.equal(failed.status,'blocked-incomplete-coverage');
assert(second.daily.firstEvent.startsWith('2026-12-21'));
const v={lat:24.1,lon:120.45,speed_kmh:5,direction_deg:90,quality:.9};
const iso=x=>new Date(now+x).toISOString();
const raw={verified:true,forecast_eligible:true,available_at:iso(-1000),observation_at:iso(-H/3),previous_observation_at:iso(-H/2),interval_seconds:600,time_quality:'embedded_confirmed',current_frame_sha256:'a'.repeat(64),previous_frame_sha256:'b'.repeat(64),vectors:[v]};
const point=Object.freeze({...v,s:41,event:'2026-12-20T13:30',screenKind:'300km',coreTransmission:.7,independentPathCoverage:1,model:'ecmwf_ifs',weatherValues:cloud});
const compare=(m,p=point)=>compareMotion(m,snapshot,[p],now);
assert.equal(compare(raw).length,1);
assert.equal(compare(raw)[0].baseline,41);
for(const change of [{previous_frame_sha256:raw.current_frame_sha256},{available_at:iso(1000)},{available_at:null},{verified:false},{forecast_eligible:false},{interval_seconds:2000},{vectors:[]},{time_quality:'metadata_bracketed'}])assert.deepEqual(compare({...raw,...change}),[]);
for(const change of [{screenKind:'local-weather-only'},{independentPathCoverage:.83},{event:'2026-12-20T17:00'},{event:'2026-12-20T12:45'}])assert.deepEqual(compare(raw,{...point,...change}),[]);
console.log('Offline only: daily coverage '+full.length+'/74, rotation, quota, shadow eligibility PASS');
import {liveMotion,motionWindow} from '../backend/weather/preview_satellite_motion.mjs';
assert.equal(liveMotion(raw,{now}).vectors.length,1);
for(const [change,reason] of [
 [{observation_at:null},'missing-observation-time'],
 [{observation_at:iso(1)},'future-observation'],
 [{observation_at:iso(-H-1)},'expired-observation'],
 [{previous_frame_sha256:raw.current_frame_sha256},'invalid-frame-hashes'],
 [{available_at:undefined},'invalid-frame-availability'],
 [{available_at:iso(1)},'invalid-frame-availability'],
 [{time_quality:'metadata_bracketed'},'unverified-frame-time'],
 [{forecast_eligible:undefined},'collector-ineligible'],
 [{interval_seconds:2000},'invalid-frame-interval']
]){
 const result=liveMotion({...raw,...change},{now});
 assert.equal(result.reason,reason);
 assert.equal(result.vectors.length,0);
}
for(const [time,open] of [['07:30',true],['07:31',false],['11:00',true],['18:00',true],['18:01',false],['20:30',true],['00:15',true]]){
 assert.equal(motionWindow(Date.parse('2026-12-20T'+time+':00+08:00')).startsWith('擷取時段內'),open);
}


// Real incident timing, synthetic weather/native locations only. No network.
const incident=Date.parse('2026-12-23T07:30:00+08:00');
const incidentHours=Array.from({length:96},(_,i)=>new Date(Math.floor(incident/H)*H+(i-12)*H+8*H).toISOString().slice(0,16));
const incidentRow=(lat,lon)=>({...row(lat,lon),hourly:{time:incidentHours,...Object.fromEntries(fields.map(f=>[f,incidentHours.map(()=>cloud[f])]))}});
const incidentBase=t=>({fetchedAt:t,records:dailyPathCohorts(t).primary.map(({lat,lon})=>({lat,lon,models:{ecmwf_ifs:{...incidentRow(lat,lon),v50FetchedAt:t},gfs_seamless:{...incidentRow(lat,lon),v50FetchedAt:t}}}))});
const mockIncident=async url=>{const q=new URL(url).searchParams;return Response.json(q.get('latitude').split(',').map((x,i)=>incidentRow(+x,+q.get('longitude').split(',')[i])));};
const cycle=(t,previous)=>supplementOffshore(incidentBase(t),null,offshoreEvents(t),{now:t,previous,includeDaily:true,fetcher:mockIncident,reserve:async n=>{assert(n<=320);return true;}});
const a=await cycle(incident,null);
const b=await cycle(incident+8*H,a.supplemental);
const c=await cycle(incident+14*H,b.supplemental);
for(const r of [a,b,c])assert(r.points.length<=80&&r.supplemental.records.length<=160);
assert(b.daily.continuity.primaryEvent.startsWith('2026-12-24T06:'));
assert.equal(b.daily.continuity.primary.withoutGaps,74,'After an 8-hour collection gap, protect next sunrise at the expiry horizon');
assert(b.daily.continuity.following.withoutGaps<74,'A budget-limited recovery must not claim full continuity');
assert.notEqual(b.status,'sample-coverage-pass');
assert.equal(c.daily.continuity.primary.withoutGaps,74);
// Preserve the old 74/74 assertion at the exact 12-hour boundary.
const exact=c.daily.continuity.nextAllowedAt;
const atExact={fetchedAt:incident+14*H,records:[...incidentBase(incident+14*H).records,...c.supplemental.records]};
for(const batch of [dailyPathCohorts(exact).primary,dailyPathCohorts(exact).following]){
 assert.equal(batch.filter(e=>{const p=cachedSolarScreen(atExact,e,{now:exact}).tiers.core300;return p.independentCoverage===1&&Number.isFinite(p.transmission);}).length,74);
}
// One second later the preceding batch expires. Do not falsely pass this case.
assert(c.daily.continuity.following.withoutGaps<74);
assert.equal(c.daily.continuity.status,'projected-coverage-risk');
assert.notEqual(c.status,'sample-coverage-pass');
console.log('Expiry rotation regression PASS',JSON.stringify({late:b.daily.continuity,recovered:c.daily.continuity}));

// Reproduce the interrupted publication: a paid request may finish but the
// final write fails. The durable attempt must prevent another paid batch on
// an hourly tick, and must not make the prior weather appear newer.
import {refreshOffshore} from '../backend/preview-worker/offshore-refresh.mjs';
import {encodeSnapshot,decodeSnapshot} from '../backend/preview-worker/compression.mjs';
const due=incident+14*H,base=incidentBase(due);
// The Worker core contract uses 80 real coordinates (74 map points + 6).
base.records.push(...base.records.slice(0,6).map(p=>({...p,lat:p.lat+0.001})));
base.cooldownUntil=0;
const original=b.supplemental;
const encodeRow=async s=>{const v=await encodeSnapshot(JSON.stringify(s));return {data:v.data,original_bytes:v.originalBytes,compressed_bytes:v.compressedBytes,sha256:v.sha256};};
let stored=await encodeRow(original),reserved=0,writes=0,attemptSeen=false,failPublication=true;
const db={prepare(sql){let vals=[];return {bind(...args){vals=args;return this;},
 async all(){return {meta:{size_after:1000000},results:[{payload:JSON.stringify(base)}]};},
 async first(){return stored;},
 async run(){
  if(sql.startsWith('INSERT INTO v50_quota'))reserved+=vals[1];
  if(sql.startsWith('INSERT INTO v50_offshore_supplement')){
   writes++;
   if(writes===2&&failPublication)throw Error('simulated interrupted publication');
   stored={data:vals[0],original_bytes:vals[1],compressed_bytes:vals[2],sha256:vals[3]};
  }
  return {meta:{changes:1}};
 }};}};
const env={V50_SCHEDULE_ENABLED:'true',V50_REFRESH_ENABLED:'true',V50_CACHE:db};
const guarded=async()=>({status:'shared-budget-pass'});
const verifiedMock=async url=>{
 const pending=JSON.parse(await decodeSnapshot(stored));
 attemptSeen||=pending.collectionState==='attempt-started'&&pending.lastAttemptAt===due&&pending.fetchedAt===original.fetchedAt;
 return mockIncident(url);
};
await assert.rejects(refreshOffshore(env,guarded,{now:due,fetcher:verifiedMock}),/interrupted publication/);
assert(attemptSeen,'Attempt checkpoint must exist before provider call');
const pending=JSON.parse(await decodeSnapshot(stored));
assert.equal(pending.lastAttemptAt,due);
assert.equal(pending.fetchedAt,original.fetchedAt);
assert.deepEqual(pending.records,original.records);
const paid=reserved;
assert.equal((await refreshOffshore(env,guarded,{now:due+H,fetcher:async()=>{throw Error('must not fetch');}})).status,'cooldown-or-not-due');
assert.equal(reserved,paid);
failPublication=false;
console.log('Interrupted offshore publication: durable attempt, retained weather and no double reservation PASS');



// Only 300 km is active; a fully covered core must not spend spare quota.
// Dense synthetic 300 km cache leaves spare capacity; no real upstream calls.
const tierNow=incident+14*H;
const {independentPathGaps,coreIndependentGaps}=await import('../backend/weather/preview_path_lookup.mjs');
const tierEvents=[...offshoreEvents(tierNow),...dailyPathCohorts(tierNow).primary,...dailyPathCohorts(tierNow).following,...dailyPathCohorts(tierNow+6*H).primary,...dailyPathCohorts(tierNow+6*H).following];
const coreLocations=new Map(tierEvents.flatMap(e=>coreIndependentGaps(null,e,{now:tierNow})).map(g=>[g.lat.toFixed(4)+','+g.lon.toFixed(4),g]));
const dense={fetchedAt:tierNow,records:[...coreLocations.values()].map(({lat,lon})=>({lat,lon,models:{ecmwf_ifs:{...incidentRow(lat,lon),v50FetchedAt:tierNow},gfs_seamless:{...incidentRow(lat,lon),v50FetchedAt:tierNow}}}))};
let tierReservations=0;
const tierResult=await supplementOffshore(dense,null,offshoreEvents(tierNow),{now:tierNow,includeDaily:true,fetcher:mockIncident,reserve:async n=>{tierReservations+=n;return true;}});
assert.equal(tierResult.status,'no-gaps');
assert.equal(tierReservations,0);
assert.equal(tierResult.providerCalls,0);
assert.equal(tierResult.points.length,0);
for(const e of tierEvents){
 const c=cachedSolarScreen(dense,e,{now:tierNow});
 assert.deepEqual(Object.keys(c.tiers),['core300']);
 assert.equal(c.independentTier,300);
 assert.equal(c.used.length,6);
 assert(c.used.every(p=>p.distanceM<=300000));
 assert.equal(c.tiers.core300.independentCoverage,1);
}
assert.deepEqual(coreIndependentGaps(dense,tierEvents[0],{now:tierNow}),independentPathGaps(dense,tierEvents[0],{now:tierNow,pathKm:800}).filter(g=>g.distanceM<=300000));
assert.throws(()=>independentPathGaps(dense,tierEvents[0],{pathKm:999}),RangeError);
console.log('300 km only: complete core leaves spare quota unused; no longer-path lookups or calls PASS');

await import('./preview_offshore_native_replay.test.mjs');


{
// Replay the actual 2026-12-31 offshore acquisition and Jan 1 hourly start:
// 21:30:59.146 + 6h is 03:30:59.146; base refresh began 03:30:37.348.
// The old 15-second tolerance would miss the legal boundary at a 03:30:39 start.
const last=Date.parse('2026-12-31T21:30:59.146+08:00');
const due=last+6*H;
const start=Date.parse('2027-01-01T03:30:39.236+08:00');
let fakeNow=start, waits=[];
const clock=()=>fakeNow;
const sleep=async ms=>{waits.push(ms);fakeNow+=ms;};
let boundary=await alignOffshoreRenewal(start,{lastAttemptAt:last},{clock,sleep});
assert.equal(waits.length,1);
assert.equal(boundary.nextAllowedAt,due);
assert.equal(boundary.now,due+100);
assert.equal(boundary.waitRequestedMs,due-start+100);
// Not yet within a minute: no extra attempt or advancement.
fakeNow=due-60001;waits=[];
boundary=await alignOffshoreRenewal(fakeNow,{lastAttemptAt:last},{clock,sleep});
assert.equal(waits.length,0);assert.equal(boundary.now,due-60001);
// Exactly due: no unnecessary sleep.
fakeNow=due;
boundary=await alignOffshoreRenewal(fakeNow,{lastAttemptAt:last},{clock,sleep});
assert.equal(waits.length,0);assert.equal(boundary.now,due);
// A historical/offline clock is not changed by the production wait helper.
fakeNow=due+H;
boundary=await alignOffshoreRenewal(start,{lastAttemptAt:last},{clock,sleep});
assert.equal(boundary.now,start);assert.equal(waits.length,0);
// A premature timer wake must not manufacture the due time.
fakeNow=start;
boundary=await alignOffshoreRenewal(start,{lastAttemptAt:last},{clock,sleep:async()=>{}});
assert.equal(boundary.now,start);assert(boundary.now<due);
// No previous collection: no wait.
boundary=await alignOffshoreRenewal(start,null,{clock,sleep});
assert.equal(boundary.nextAllowedAt,null);assert.equal(boundary.waitRequestedMs,0);
console.log('Offshore exact six-hour boundary replay and bounded wait passed');
}


{
// Quota regression: observed UTC 2027-01-01 reservation history from the
// hourly preview health/offshore caches. Replay only the authorization choices;
// no simulated refresh is claimed to be a new successful online acquisition.
const quotaAt=s=>Date.parse(s+'+08:00');
const quotaDayStart=quotaAt('2027-01-01T08:00:00');
const quotaDayEnd=quotaAt('2027-01-02T08:00:00');
assert.equal(remainingRenewalSlots(quotaDayStart),4);
assert.equal(remainingRenewalSlots(quotaDayEnd-1),1);
assert.equal(remainingRenewalSlots(quotaDayEnd-1,quotaDayEnd-1000),0);
assert.equal(remainingRenewalSlots(quotaDayEnd,quotaDayEnd-1000),4);
assert.equal(remainingRenewalSlots(quotaDayStart,quotaDayStart+1),4);
assert.equal(remainingRenewalSlots(quotaDayStart,NaN),4);
const E='ecmwf_ifs',G='gfs_seamless';
const observed=[
 ['2027-01-01T09:30:37',[E,G]],['2027-01-01T10:30:39','offshore'],
 ['2027-01-01T11:30:37',[G]],['2027-01-01T14:30:37',[G]],
 ['2027-01-01T15:30:37',[E,G]],['2027-01-01T16:30:40','offshore'],
 ['2027-01-01T21:30:37',[E,G]],['2027-01-01T22:30:41','offshore'],
 ['2027-01-01T23:30:37',[G]],['2027-01-02T02:30:37',[G]],
 ['2027-01-02T03:30:37',[E,G]],['2027-01-02T04:30:42','offshore']
];
let used=0,lastOffshoreAttempt=quotaAt('2027-01-01T04:30:39'),lastEcmwfFetched=quotaAt('2027-01-01T03:30:37');
const skipped=[],protectedRefreshes=[];
for(const [stamp,models] of observed){
 const now=quotaAt(stamp);
 if(models==='offshore'){
  assert(now-lastOffshoreAttempt>=6*3600000);
  assert(used+320<=3000,'all four observed/planned legal offshore slots retain funds');
  lastOffshoreAttempt=now;used+=320;protectedRefreshes.push(stamp);continue;
 }
 let a=allocateCoreBudget({now,used,pointCount:80,models,lastEcmwfFetched});
 if(a.models.length<models.length)a=allocateCoreBudget({now,used,pointCount:80,models,lastEcmwfFetched,lastOffshoreAttempt});
 assert(used+a.reserve<=3000);
 if(a.models.includes(E))lastEcmwfFetched=now;
 if(a.models.length<models.length)skipped.push([stamp,models.filter(m=>!a.models.includes(m))]);
 used+=a.reserve;
}
assert.equal(used,2880);
assert.equal(protectedRefreshes.length,4);
assert.deepEqual(skipped,[['2027-01-01T23:30:37',[G]],['2027-01-02T02:30:37',[G]]]);
const late={now:quotaAt('2027-01-02T03:30:37'),used:2400,pointCount:80,models:[E,G],lastOffshoreAttempt:quotaAt('2027-01-01T22:30:41')};
assert.deepEqual(allocateCoreBudget(late).models,[E]);
assert.equal(allocateCoreBudget(late).reserve,160);
assert.equal(allocateCoreBudget({...late,used:2880}).reserve,0);
assert.equal(allocateCoreBudget({...late,used:0,scheduled:false}).offshoreHold,0);
console.log('Observed quota timeline replay: 2880/3000 including fourth offshore authorization; no live acquisition inferred.');
}
