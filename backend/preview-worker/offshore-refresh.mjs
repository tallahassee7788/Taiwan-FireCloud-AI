import {supplementOffshore} from '../weather/preview_offshore_gap.mjs';
import {encodeSnapshot,decodeSnapshot} from './compression.mjs';
import {PREVIEW_RESERVED_LIMIT} from '../weather/preview_model_updates.mjs';

const H=3600000;
const OFFSHORE_INTERVAL=6*H, MAX_BOUNDARY_WAIT=60000;
// The hourly cron can start tens of seconds before an earlier collection's
// actual timestamp plus six hours. Wait within this invocation, not until
// the next hourly tick. Keep the persisted timestamp and strict guard intact.
export async function alignOffshoreRenewal(now,previous,{clock=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const due=Number.isFinite(previous?.lastAttemptAt)?previous.lastAttemptAt+OFFSHORE_INTERVAL:null;
 const remaining=due===null?null:due-now;
 if(remaining>0&&remaining<=MAX_BOUNDARY_WAIT&&Math.abs(clock()-now)<15000){
  await sleep(remaining+100);
  return {now:clock(),nextAllowedAt:due,waitRequestedMs:remaining+100};
 }
 return {now,nextAllowedAt:due,waitRequestedMs:0};
}
export function offshoreEvents(now){
 const time=new Date(Math.ceil(now/H)*H+8*H).toISOString().slice(0,16);
 return [[25.1,121.45],[23.85,120.35],[22.85,120.25],[22.04,121.55]].flatMap(([lat,lon])=>[110,250].map(azimuth=>({lat,lon,azimuth,elevation:0,time})));
}
export async function refreshOffshore(env,guard,{now=Date.now(),fetcher=fetch,clock=Date.now,sleep}={}){
 if(env.V50_SCHEDULE_ENABLED!=='true'||env.V50_REFRESH_ENABLED!=='true')return {status:'disabled'};
 const db=env.V50_CACHE,owner=crypto.randomUUID();
 const lock=await db.prepare("INSERT INTO v50_lock(id,expires_at,owner) VALUES('refresh',?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?").bind(now+H,owner,now).run();
 if(lock.meta.changes!==1)return {status:'locked'};
 try{
  const current=await db.prepare("SELECT payload FROM v50_weather WHERE id='current'").all();
  const bytes=current.meta?.size_after;
  if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>=390000000)return {status:'storage-guard'};
  const snapshot=JSON.parse(current.results[0].payload);
  if(!Number.isFinite(snapshot.cooldownUntil)||snapshot.cooldownUntil>now)return {status:'cooldown'};
  if(!Number.isFinite(snapshot.fetchedAt)||snapshot.fetchedAt>now||now-snapshot.fetchedAt>12*H||snapshot.records?.length!==80)return {status:'no-fresh-core'};
  const prior=await db.prepare("SELECT * FROM v50_offshore_supplement WHERE id='current'").first();
  const previous=prior?JSON.parse(await decodeSnapshot(prior)):null;
  const renewal=await alignOffshoreRenewal(now,previous,{clock,sleep});
  now=renewal.now;
  // If the timer wakes early, supplementOffshore still refuses acquisition.
  // Report the real decision timestamps so a skipped boundary can be proven.
  const writeSupplement=async next=>{
   const c=await encodeSnapshot(JSON.stringify(next));
   const write=await db.prepare("INSERT INTO v50_offshore_supplement(id,data,original_bytes,compressed_bytes,sha256) SELECT 'current',?,?,?,? WHERE EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,original_bytes=excluded.original_bytes,compressed_bytes=excluded.compressed_bytes,sha256=excluded.sha256").bind(c.data,c.originalBytes,c.compressedBytes,c.sha256,owner).run();
   if(write.meta.changes!==1)throw Error('Offshore lease lost');
  };
  const result=await supplementOffshore(snapshot,null,offshoreEvents(now),{now,previous,fetcher,renewBeforeMs:3*H,includeDaily:true,reserve:async n=>{
   if((await guard(env,db,now,n)).status!=='shared-budget-pass')return false;
   const day=new Date(now).toISOString().slice(0,10);
   const q=await db.prepare("INSERT INTO v50_quota(day,reserved) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET reserved=reserved+excluded.reserved WHERE reserved+excluded.reserved<=?").bind(day,n,PREVIEW_RESERVED_LIMIT).run();
   if(q.meta.changes!==1)return false;
   // Durably record an authorized attempt before any provider call. If the
   // Worker is interrupted, the next cron must respect the same six-hour
   // guard, not reserve another batch. Never advance data acquisition stamps.
   await writeSupplement({...previous,records:previous?.records??[],fetchedAt:previous?.fetchedAt??null,lastAttemptAt:now,lastError:'Offshore attempt started; completion not yet recorded',collectionState:'attempt-started'});
   return true;
  },persistSupplement:async next=>{
   if(next.cooldownUntil>now){
    await db.prepare("UPDATE v50_weather SET payload=json_set(payload,'$.cooldownUntil',?) WHERE id='current' AND EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?)").bind(next.cooldownUntil,owner).run();
   }
   await writeSupplement({...next,collectionState:'stored'});
  }});
  const next=result.supplemental;
  return {status:result.status,points:result.points.length,daily:result.daily,requests:result.providerCalls,renewal:{checkedAt:now,nextAllowedAt:renewal.nextAllowedAt,waitRequestedMs:renewal.waitRequestedMs},fetchedAt:next?.fetchedAt??previous?.fetchedAt??null};
 }finally{await db.prepare("DELETE FROM v50_lock WHERE id='refresh' AND owner=?").bind(owner).run()}
}


