import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCwa,mergeCwa,cwaDue,refreshCwaDataset,readCwaCache,cwaShadow} from '../backend/weather/preview_cwa.mjs';
const now=Date.parse('2026-12-18T12:10:00+08:00'),m=60000;
const a='O-A0001-001',b='O-A0003-001';
const station=(id,time=now,rh=80)=>({StationId:id,ObsTime:{DateTime:new Date(time).toISOString()},GeoInfo:{Coordinates:[{CoordinateName:'TWD97',StationLatitude:'0',StationLongitude:'0'},{CoordinateName:'WGS84',StationLatitude:'24',StationLongitude:'121'}],StationAltitude:'100'},WeatherElement:{RelativeHumidity:rh}});
const envelope=(...s)=>({records:{Station:s}});
test('valid time, RH, WGS84, source cadence, station ID dedup and tie precedence',()=>{
 const hourly=normalizeCwa(envelope(station('X',now-m),station('X',now-2*m),station('STALE',now-181*m),station('FUTURE',now+m),station('BAD',now,'-99'),station('BLANK',now,'')),a,now);
 assert.equal(hourly.length,1);assert.equal(hourly[0].humidity_pct,80);
 const fast=normalizeCwa(envelope(station('x',now-m,60),station('Y',now,73)),b,now);
 const fused=mergeCwa([...hourly,...fast],now);
 assert.equal(fused.length,2);assert.equal(fused[0].dataset_id,b);assert.equal(fused[0].humidity_pct,60);
 assert.deepEqual(cwaDue(now),[a,b]);assert.deepEqual(cwaDue(now+10*m),[b]);assert.deepEqual(cwaDue(now+m),[]);
 assert.equal(mergeCwa(fused,now+181*m).length,0);
});
function mockDb(){
 const rows=new Map();
 return {rows,prepare(sql){let args=[];return {bind(...a){args=a;return this},all:async()=>({results:[...rows.values()]}),run:async()=>{
  if(sql.startsWith('INSERT')){const [id,slot,t,check]=args,old=rows.get(id);if(old&&(old.last_slot>=slot||old.cooldown_until>check))return {meta:{changes:0}};rows.set(id,{...old,dataset_id:id,last_slot:slot,last_attempt_at:t,status:'fetching',cooldown_until:old?.cooldown_until??0});}
  else if(sql.includes('SET payload=')){const [payload,fetched_at,status,cooldown_until,id,slot]=args,r=rows.get(id);if(r.last_slot!==slot)return {meta:{changes:0}};Object.assign(r,{payload,fetched_at,status,cooldown_until});}
  else{const [status,cooldown_until,id,slot]=args,r=rows.get(id);if(r.last_slot!==slot)return {meta:{changes:0}};Object.assign(r,{status,cooldown_until});}
  return {meta:{changes:1}};
 }};}};
}
test('one request per slot, 429 persistence, last-good fallback and stale rejection',async()=>{
 const db=mockDb(),env={V50_CACHE:db,CWA_API_KEY:'test-key',V50_CWA_ENABLED:'true'};let calls=0;
 const ok=async()=>{calls++;return new Response(JSON.stringify(envelope(station('x'))));};
 assert.equal((await refreshCwaDataset({...env,CWA_API_KEY:''},b,now,{now,fetcher:ok})).status,'disabled-or-missing-key');
 assert.equal((await refreshCwaDataset(env,b,now,{now,fetcher:ok})).status,'stored');
 assert.equal((await refreshCwaDataset(env,b,now,{now,fetcher:ok})).status,'duplicate-or-cooldown');
 assert.equal(calls,1);
 const fail=async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':'3600'}});};
 assert.equal((await refreshCwaDataset(env,b,now+10*m,{now:now+10*m,fetcher:fail})).status,'rate-limited');
 assert.equal((await refreshCwaDataset(env,b,now+20*m,{now:now+20*m,fetcher:ok})).status,'duplicate-or-cooldown');
 assert.equal(calls,2);
 const retained=await readCwaCache(db,now+20*m);assert.equal(retained.stations.length,1);assert.equal(retained.datasets[b].status,'rate-limited');
 assert.equal((await readCwaCache(db,now+181*m)).stations.length,0);
});
test('near-term same-model CWA correction preserves A and only emits an experimental B',()=>{
 const fields=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','precipitation','relative_humidity_2m'];
 const h={time:['2026-12-18T12:00','2026-12-18T13:00'],...Object.fromEntries(fields.map(f=>[f,[f==='visibility'?20000:60,f==='visibility'?20000:60]]))};
 const record={models:{ecmwf_ifs:{hourly:h},gfs_seamless:{hourly:h}}};
 const event={lat:24,lon:121,time:'2026-12-18T12:30'};
 const selected={fusion:'ecmwf80-gfs20',values:{relative_humidity_2m:60}};
 const observations=normalizeCwa(envelope(station('x',now,100)),b,now);
 const input={score:80,record,event,selected,stations:observations,now,ground:100};
 const x=cwaShadow(input);assert.equal(x.scoreA,80);assert.equal(x.count,1);assert(x.humidityAfter>60);assert.equal(x.status,'experimental-shadow');assert(x.scoreB<=80);
 for(const override of [{ground:null},{stations:[]},{event:{...event,time:'2026-12-18T17:00'}},{event:{...event,lat:25}}]){const y=cwaShadow({...input,...override});assert.equal(y.count,0);assert.equal(y.scoreB,80);}
});
