import assert from 'node:assert/strict';
import {runScheduledRefresh} from './index.mjs';
const now=1797408777559,points=Array.from({length:80},(_,i)=>({lat:22+i*.02,lon:121,models:{}}));let claims=0,updates=0,calls=0,seen=new Set();
const db={prepare(sql){return {bind(...args){return {run:async()=>{if(sql.startsWith('INSERT INTO v50_schedule_runs')){if(seen.has(args[0]))return {meta:{changes:0}};seen.add(args[0]);claims++;return {meta:{changes:1}};}if(sql.startsWith('UPDATE v50_schedule_runs'))updates++;return {meta:{changes:1}};}};},run:async()=>({meta:{changes:1}}),first:async()=>({payload:JSON.stringify({records:points})})};}};
const env={V50_CACHE:db,V50_REFRESH_ENABLED:'true',V50_SCHEDULE_ENABLED:'true'};
const refresh=async(_e,p)=>{calls++;assert.equal(p.length,80);return {status:'not-due'};};
assert.equal((await runScheduledRefresh({...env,V50_SCHEDULE_ENABLED:'false'},now,{now,refresh})).status,'disabled');
assert.equal((await runScheduledRefresh(env,now-7200000,{now,refresh})).status,'invalid-or-delayed-event');
assert.equal((await runScheduledRefresh(env,now,{now,refresh})).status,'scheduled-not-due');
assert.equal((await runScheduledRefresh(env,now,{now,refresh})).status,'duplicate');
assert.equal(calls,1);assert.equal(claims,1);assert.equal(updates,1);
console.log('Scheduled refresh deduplication, disabled and cooldown delegation PASS');

// Regression: an hourly tick just before a prior lease expires would skip an
// entire subsequent hour. Only the refused lock acquisition may retry.
const next=now+3600000;
let clockNow=next,tries=0;
const waits=[];
const shortLock=async(_e,_p,t)=>{
 tries++;
 if(tries===1)return {status:'locked',expiresAt:next+107};
 assert(t>=next+107);
 return {status:'not-due'};
};
const options={now:next,refresh:shortLock,clock:()=>clockNow,sleep:async ms=>{waits.push(ms);clockNow+=ms;}};
assert.equal((await runScheduledRefresh(env,next,options)).status,'scheduled-not-due');
assert.deepEqual(waits,[207]);assert.equal(tries,2);
assert.equal((await runScheduledRefresh(env,next,options)).status,'duplicate');
assert.equal(tries,2);
for(const [i,until] of [[1,next+60000],[2,null]]){
 const t=next+i;
 let calls=0;
 const result=await runScheduledRefresh(env,t,{now:t,clock:()=>t,refresh:async()=>{calls++;return {status:'locked',expiresAt:until};},sleep:async()=>{throw Error('Must not wait on long or unknown lease');}});
 assert.equal(result.status,'scheduled-locked');assert.equal(calls,1);
}

import {duePreviewModels} from '../weather/preview_cache.mjs';
import {previewRefreshInterval} from './index.mjs';
const tick=Date.parse('2026-12-21T10:30:37.312+08:00'),six=previewRefreshInterval(tick);
assert.equal(six,21600000);
const cache={lastAttemptAt:tick-six+64,modelFetchedAt:{ecmwf_ifs:tick-six+64,gfs_seamless:tick-8*3600000}};
assert.equal(duePreviewModels(cache,tick,six).length,2);
cache.modelFetchedAt.ecmwf_ifs=tick-six+30001;
assert.deepEqual(duePreviewModels(cache,tick,six),['gfs_seamless']);
assert.deepEqual(duePreviewModels({...cache,modelAttemptAt:{gfs_seamless:tick-1000}},tick,six),[]);
assert.equal(previewRefreshInterval(tick+3600000),3600000);

