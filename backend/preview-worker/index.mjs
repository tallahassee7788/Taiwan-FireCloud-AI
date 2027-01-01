import {satelliteMetadata} from './satellite-metadata.mjs';
import * as recovery from './review-recovery.mjs';
import {refreshOffshore} from './offshore-refresh.mjs';
import {photoReview,reviewedInputs,catchUpReviewed} from "./photo-review.mjs";
// Isolated preview worker. Scheduled and authenticated refresh only; public requests are cache reads.
import {collectPreview,duePreviewModels} from '../weather/preview_cache.mjs';
import {storeCompressedSnapshot,encodeSnapshot,decodeSnapshot} from './compression.mjs';
import {archiveCurrent,eligibleWeatherLocation,matchWeatherStates,pairArchived} from './forecast-evidence.mjs';
import {readHistory} from './history.mjs';
import {dailyLearningAudit} from './learning-audit.mjs';
import {fetchModelPublications,planModelRefresh,allocateCoreBudget,PREVIEW_RESERVED_LIMIT} from '../weather/preview_model_updates.mjs';
import {cwaDue,refreshCwaDataset,readCwaCache} from '../weather/preview_cwa.mjs';
export default {
 async scheduled(controller,env,ctx){ctx.waitUntil((async()=>{
  // CWA is independent of model refresh/cooldown. The existing hourly weather trigger remains :30.
  const jobs=cwaDue(controller.scheduledTime).map(id=>refreshCwaDataset(env,id,controller.scheduledTime).then(r=>console.log('CWA scheduled '+id,JSON.stringify(r))).catch(()=>console.error('CWA scheduled cache error '+id)));
  if(new Date(controller.scheduledTime).getUTCMinutes()===30){
   jobs.push(dailyLearningAudit(env.V50_CACHE,controller.scheduledTime).then(r=>console.log('Learning audit '+JSON.stringify({status:r.status,day:r.day,changed:r.changed,matchedResearch:r.matchedResearch}))).catch(()=>console.error('Learning audit unavailable; no promotion')));
   jobs.push(catchUpReviewed(env.V50_CACHE,Date.now()).then(p=>console.log('Daily formal pairing catch-up '+JSON.stringify(p))).catch(e=>console.error('Daily formal pairing catch-up failed; retained reviewed observations',e.name)));
   jobs.push((async()=>{
    if(env.V50_SHARED_SCHEDULE_ENABLED==='true'){try{await runSharedScheduledArchive(env,controller.scheduledTime);}catch(e){console.error('Shared archive failed; independent refresh still evaluated',String(e.message||e).slice(0,200));}}
    if(env.V50_SCHEDULE_ENABLED==='true'&&env.V50_REFRESH_ENABLED==='true'){
     const result=await runScheduledRefresh(env,controller.scheduledTime);
     if(!['duplicate','invalid-or-delayed-event','disabled','scheduled-locked'].includes(result.status)){
      try{console.log('Offshore maintenance',JSON.stringify(await refreshOffshore(env,checkSharedProvider)))}
      catch(e){console.error('Offshore maintenance failed',e.name)}
     }
    }
   })());
  }
  await Promise.allSettled(jobs);
 })());},
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname==='/weather/satellite-metadata')return satelliteMetadata(request,env);
  if(url.pathname==="/weather/photo-review")return photoReview(request,env);
  if(request.method==='POST'&&url.pathname==='/weather/observation-match'){
   const origin='https://taiwan-firecloud-v50-preview.pages.dev';
   if(request.headers.get('Origin')!==origin)return new Response('Not found',{status:404});
   const headers={'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store'};
   const reply=(status,http,match)=>Response.json({status,match:match??null,providerCalls:0},{headers,status:http});
   if(!request.body||!/^text\/plain(?:\s*;|$)/i.test(request.headers.get('Content-Type')??''))return reply('invalid-observation',400);
   const reader=request.body.getReader(), decoder=new TextDecoder();
   let size=0,body='',observation;
   try{
    for(;;){
     const {done,value}=await reader.read();
     if(done)break;
     size+=value.byteLength;
     if(size>512){await reader.cancel();return reply('observation-too-large',413);}
     body+=decoder.decode(value,{stream:true});
    }
    const o=JSON.parse(body+decoder.decode());
    observation={lat:o.lat,lon:o.lon,observedAt:o.observedAt,period:o.period};
   }catch{return reply('invalid-observation',400);}
   const now=Date.now();
   if(!eligibleWeatherLocation(observation,now))return reply('invalid-observation',400);
   if(!env.V50_CACHE)return reply('archive-unavailable',503);
   try{
    const {states:[state]}=await matchWeatherStates(env.V50_CACHE,[observation],now);
    if(!state.best)return reply(state.prior?'no-compatible-grid-or-hour':'no-pre-event-archive',200);
    return reply('matched',200,state.best);
   }catch{return reply('archive-unavailable',503);}
  }
  if(request.method==='POST'&&url.pathname==='/internal/refresh'){
   if(!env.V50_REFRESH_TOKEN||request.headers.get('Authorization')!=='Bearer '+env.V50_REFRESH_TOKEN)return new Response('Not found',{status:404});

   if(url.searchParams.get('diagnostic')==='capacity'){
    try{const result=await env.V50_CACHE.prepare("SELECT id FROM v50_weather WHERE id='current'").all();const bytes=result.meta?.size_after;return Response.json({stage:'capacity',bytes:bytes??null,ready:Number.isSafeInteger(bytes)&&bytes>0&&bytes<398000000});}catch(e){return Response.json({stage:'capacity',message:String(e.message||e).slice(0,300)},{status:500});}
   }
   if(url.searchParams.get('diagnostic')==='compression'){
    try{return Response.json(await withCompressionLock(env));}catch(e){return Response.json({status:'error',stage:'compression',message:String(e.message||e).slice(0,300)},{status:500});}
   }
   if(url.searchParams.get('diagnostic')==='shared-archive'){
    try{return Response.json(await archiveSharedCache(env));}catch(e){return Response.json({status:'error',stage:'shared-archive',message:String(e.message||e).slice(0,300)},{status:500});}
   }
   if(url.searchParams.get('diagnostic')==='learning-audit'){
    try{return Response.json(await dailyLearningAudit(env.V50_CACHE,Date.now(),{force:true}));}catch(e){return Response.json({status:'blocked-audit-unavailable'},{status:500});}
   }
   if(url.searchParams.get('diagnostic')==='pairing'){
    try{const body=await request.json();return Response.json(await pairArchived(env.V50_CACHE,await reviewedInputs(env.V50_CACHE,body.observations),Date.now(),{recovery}));}catch(e){return Response.json({status:'error',stage:'pairing',message:String(e.message||e).slice(0,300)},{status:500});}
   }
   let body;try{body=await request.json();}catch{return Response.json({error:'Invalid JSON'},{status:400});}
   const points=body?.points;
   if(!Array.isArray(points)||!points.length||points.length>80||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<15||p[0]>32||p[1]<110||p[1]>135))return Response.json({error:'Invalid bounded points'},{status:400});
   if(env.V50_REFRESH_ENABLED!=='true')return Response.json({status:'disabled'},{status:503});
   try{return Response.json(await refreshLocked(env,points));}catch(e){console.error('Preview refresh failed',e);return Response.json({status:'error',stage:e.stage||'refresh',message:String(e.message||e).slice(0,300)},{status:500});}
  }
  if(request.method!=='GET'||!['/health','/weather/v50.json','/weather/offshore.json','/weather/cwa.json','/weather/history.json'].includes(url.pathname))return new Response('Not found',{status:404});
  if(!env.V50_CACHE)return Response.json({ready:false,reason:'Independent cache binding missing'},{status:503});
  if(url.pathname==='/weather/history.json'){
   const headers={'Access-Control-Allow-Origin':'https://taiwan-firecloud-v50-preview.pages.dev','Cache-Control':'no-store'};
   try{
    const result=await readHistory(env.V50_CACHE,url.searchParams.get('date'),url.searchParams.get('period'));
    return Response.json(result,{headers,status:result.status==='invalid-date-or-period'?400:200});
   }catch{return Response.json({status:'history-unavailable',providerCalls:0},{headers,status:503});}
  }
  if(url.pathname==='/weather/cwa.json'){
   try{return Response.json({...await readCwaCache(env.V50_CACHE),configured:env.V50_CWA_ENABLED==='true'&&Boolean(env.CWA_API_KEY)},{headers:{'Access-Control-Allow-Origin':'https://taiwan-firecloud-v50-preview.pages.dev','Cache-Control':'no-store'}});}
   catch{return Response.json({status:'unavailable',stations:[],datasets:{},configured:false},{status:503,headers:{'Access-Control-Allow-Origin':'https://taiwan-firecloud-v50-preview.pages.dev','Cache-Control':'no-store'}});}
  }
  const row=await env.V50_CACHE.prepare("SELECT payload FROM v50_weather WHERE id = ?").bind('current').first();
  const snapshot=row?JSON.parse(row.payload):null;
  if(url.pathname==='/weather/offshore.json'){
    try{
      const row=await env.V50_CACHE.prepare("SELECT * FROM v50_offshore_supplement WHERE id='current'").first();
      if(!row)return Response.json({error:'Supplement unavailable'},{status:503});
      const supplement=JSON.parse(await decodeSnapshot(row));
      if(!Number.isFinite(supplement.fetchedAt)||supplement.fetchedAt>Date.now()||Date.now()-supplement.fetchedAt>43200000)return Response.json({error:'Supplement stale'},{status:503});
      return Response.json(supplement,{headers:{'Access-Control-Allow-Origin':'https://taiwan-firecloud-v50-preview.pages.dev','Cache-Control':'no-store'}});
    }catch{return Response.json({error:'Supplement unavailable or invalid'},{status:503});}
  }
  if(url.pathname==='/weather/v50.json')return snapshot?Response.json(snapshot,{headers:{'Access-Control-Allow-Origin':'https://taiwan-firecloud-v50-preview.pages.dev','Cache-Control':'no-store'}}):Response.json({error:'Snapshot unavailable'},{status:503});
  const day=new Date().toISOString().slice(0,10);
  const quota=await env.V50_CACHE.prepare("SELECT reserved FROM v50_quota WHERE day=?").bind(day).first();
  const reserved=Number(quota?.reserved||0);
  const counts={ecmwf_ifs:0,gfs_seamless:0};
  for(const p of snapshot?.records||[])for(const m of Object.keys(counts))if(p.models?.[m]?.hourly?.time?.length&&Number.isFinite(p.models[m].v50FetchedAt??snapshot.fetchedAt)&&(p.models[m].v50FetchedAt??snapshot.fetchedAt)<=Date.now()&&Date.now()-(p.models[m].v50FetchedAt??snapshot.fetchedAt)<=43200000)counts[m]++;
  const age=Date.now()-snapshot?.fetchedAt;
  const ready=Number.isFinite(snapshot?.fetchedAt)&&age>=0&&age<=43200000&&Object.values(counts).every(n=>n>0);
  const schedule=await env.V50_CACHE.prepare("SELECT scheduled_at,started_at,status,fetched_at FROM v50_schedule_runs ORDER BY scheduled_at DESC LIMIT 1").first();
  const scheduleSuccess=await env.V50_CACHE.prepare("SELECT scheduled_at,started_at,status,fetched_at FROM v50_schedule_runs WHERE status='scheduled-stored-fresh' ORDER BY scheduled_at DESC LIMIT 1").first();
  const sharedEnabled=env.V50_SHARED_SCHEDULE_ENABLED==='true';
  const sharedLatest=sharedEnabled?await env.V50_CACHE.prepare("SELECT scheduled_at,status,available_at FROM v50_shared_schedule ORDER BY scheduled_at DESC LIMIT 1").first().catch(()=>null):null;
  const lease=await env.V50_CACHE.prepare("SELECT expires_at FROM v50_lock WHERE id='refresh'").first().catch(()=>undefined);
  return Response.json({refreshLease:{expiresAt:lease?.expires_at??null,active:lease===undefined?null:Number.isFinite(lease?.expires_at)&&lease.expires_at>Date.now()},sharedSchedule:{enabled:sharedEnabled,latest:sharedLatest},schedule:{enabled:env.V50_SCHEDULE_ENABLED==='true',cron:'30 * * * *',latest:schedule??null,latestSuccess:scheduleSuccess??null,notBefore:Number.isFinite(Date.parse(env.V50_REFRESH_NOT_BEFORE))?Date.parse(env.V50_REFRESH_NOT_BEFORE):null},cwaSchedule:{enabled:env.V50_CWA_ENABLED==='true'&&Boolean(env.CWA_API_KEY),cron:'*/10 * * * *',hourlyMinute:10},ready,configured:true,modelFetchedAt:snapshot?.modelFetchedAt??null,modelRunPublications:snapshot?.modelRunPublications??null,updatedModels:snapshot?.updatedModels??null,quota:{day,reserved,internalLimit:PREVIEW_RESERVED_LIMIT,internalRemaining:Math.max(0,PREVIEW_RESERVED_LIMIT-reserved),providerRemaining:null,providerVerified:false},records:snapshot?.records?.length||0,counts,fetchedAt:snapshot?.fetchedAt||null,cooldownUntil:snapshot?.cooldownUntil||null,lastAttemptAt:snapshot?.lastAttemptAt??null,lastError:snapshot?.lastError??null,modelDiagnostics:snapshot?.modelDiagnostics??null,mode:env.V50_REFRESH_ENABLED==='true'?(env.V50_SCHEDULE_ENABLED==='true'?'scheduled and authenticated refresh':'authenticated manual refresh'):'refresh disabled'});
 }
};
// Internal integration entry point only; caller must supply verified prior cooldown,
// a bounded point list, and an independently enforced quota/locking policy.
export async function refreshCandidate(points,previous,options={}){
 if(!previous||!Array.isArray(previous.records)||!Number.isFinite(previous.cooldownUntil))throw Error('Verified prior cooldown state required');
 return collectPreview(points,{...options,previous});
}

// Fail closed on missing or stale production accounting; this is estimated budget, not provider telemetry.
export function sharedProviderDecision(status,quota,{now,reserved,reserve,notBefore}){
 const gate=Date.parse(notBefore),statusAt=Date.parse(status?.updated_at),quotaAt=Date.parse(quota?.updated_at),next=Date.parse(status?.next_eligible_at),latest=quota?.archive?.latest;
 if(![now,gate,statusAt,quotaAt,next,latest,reserved,reserve].every(Number.isFinite)||reserved<0||reserve<=0)return {status:'shared-guard-unavailable'};
 if(now<gate)return {status:'shared-not-before',until:gate};
 if(quota.utc_day!==new Date(now).toISOString().slice(0,10)||statusAt>now||quotaAt>now||latest>now||now-latest>21600000||now-quotaAt>21600000||now-statusAt>21600000||quotaAt<latest||statusAt>latest+300000)return {status:'shared-accounting-stale'};
 // Do not overlap a production update or a longer backoff. Require a settled successful publication.
 if(now-quotaAt<600000||next-now<1800000||next-statusAt>21660000||!['checked','comparison_reserved'].includes(quota.reason))return {status:'shared-update-or-backoff'};
 const used=quota.estimated_openmeteo_units,limit=quota.estimated_daily_budget,mainNext=quota.estimated_next_refresh_units;
 if(![used,limit,mainNext].every(Number.isFinite)||used<0||limit<=0||mainNext<=0)return {status:'shared-guard-unavailable'};
 const midnight=Date.parse(new Date(now).toISOString().slice(0,10)+'T00:00:00Z')+86400000;
 const mainReserve=mainNext*(Math.ceil((midnight-now)/21600000)+1);
 // Leave additional headroom for production retries and separately accounted traffic.
 if(used+reserved+reserve+mainReserve+1000>Math.min(limit,8000))return {status:'shared-quota-headroom'};
 return {status:'shared-budget-pass',estimatedCombined:used+reserved+reserve,mainReserve};
}
export async function checkSharedProvider(env,db,now,reserve){
 // Single-version cutover is opt-in only after legacy upstream jobs are disabled.
 if(env.V50_SINGLE_PROVIDER==='true'){
  const notBefore=Date.parse(env.V50_REFRESH_NOT_BEFORE);
  if(!Number.isFinite(notBefore))return {status:'single-guard-unavailable'};
  if(now<notBefore)return {status:'shared-not-before',until:notBefore};
  const row=await db.prepare("SELECT reserved FROM v50_quota WHERE day=?").bind(new Date(now).toISOString().slice(0,10)).first();
  const used=Number(row?.reserved??0);
  if(!Number.isSafeInteger(used)||used<0||!Number.isSafeInteger(reserve)||reserve<1||reserve>500||used+reserve>PREVIEW_RESERVED_LIMIT)return {status:'single-budget-limit'};
  return {status:'shared-budget-pass',mode:'single-provider',reserved:used};
 }

 if(!Number.isFinite(Date.parse(env.V50_REFRESH_NOT_BEFORE)))return {status:'shared-guard-unavailable'};
 if(now<Date.parse(env.V50_REFRESH_NOT_BEFORE))return {status:'shared-not-before',until:Date.parse(env.V50_REFRESH_NOT_BEFORE)};
 try{
  const base='https://raw.githubusercontent.com/tallahassee7788/Taiwan-FireCloud-AI/main/frontend/weather/';
  const read=async name=>{const r=await fetch(base+name,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Shared accounting unavailable');return r.json();};
  const [status,quota,row]=await Promise.all([read('forecast-status.json'),read('quota-status.json'),db.prepare("SELECT reserved FROM v50_quota WHERE day=?").bind(new Date(now).toISOString().slice(0,10)).first()]);
  return sharedProviderDecision(status,quota,{now,reserved:Number(row?.reserved??0),reserve,notBefore:env.V50_REFRESH_NOT_BEFORE});
 }catch{return {status:'shared-guard-unavailable'};}
}

 // Private refresh orchestration. Never exposed as a public HTTP endpoint.
 export function previewRefreshInterval(now){
 // Solar approximation for central Taiwan, local standard time (UTC+8).
 const local=new Date(now+28800000);
 const day=Math.floor((Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate())-Date.UTC(local.getUTCFullYear(),0,0))/86400000);
 const rad=Math.PI/180, b=2*Math.PI*(day-81)/365;
 const eq=9.87*Math.sin(2*b)-7.53*Math.cos(b)-1.5*Math.sin(b);
 const dec=23.44*rad*Math.sin(b);
 const angle=Math.acos((Math.sin(-0.833*rad)-Math.sin(23.7*rad)*Math.sin(dec))/(Math.cos(23.7*rad)*Math.cos(dec)))/rad;
 const noon=720-4*(120.9-120)-eq;
 const minute=local.getUTCHours()*60+local.getUTCMinutes();
 const before=(t,window)=>((t-minute+1440)%1440)<=window;
 return before(noon-4*angle,480)||before(noon+4*angle,360)?3600000:21600000;
}
export async function refreshLocked(env,points,now=Date.now(),{metadata=fetchModelPublications,collect=refreshCandidate}={}){
 const db=env.V50_CACHE;
 if(!db||env.V50_REFRESH_ENABLED!=='true')throw Error('Preview refresh disabled');
 const owner=crypto.randomUUID();
 let stage='lock';
 const lock=await db.prepare("INSERT INTO v50_lock(id,expires_at,owner) VALUES('refresh',?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?").bind(now+3600000,owner,now).run();
 if(lock.meta.changes!==1){
  const active=await db.prepare("SELECT expires_at FROM v50_lock WHERE id='refresh'").first();
  return {status:'locked',expiresAt:active?.expires_at??null};
 }
 try{
 stage='prior-snapshot';
 const row=await db.prepare("SELECT payload FROM v50_weather WHERE id='current'").first();
 if(!row)throw Error('Prior snapshot must be migrated before refresh');
 const previous=JSON.parse(row.payload);
 if(!Number.isFinite(previous.cooldownUntil)||!Array.isArray(previous.records))throw Error('Invalid prior snapshot');
 if(previous.cooldownUntil>now)return {status:'cooldown',until:previous.cooldownUntil};
 const refreshIntervalMs=previewRefreshInterval(now);
 const due=duePreviewModels(previous,now,refreshIntervalMs);
 if(!due.length)return {status:'not-due'};
 // Conservative internal reservation: both models, every point, double weight.
 // This is an internal estimate, not provider-reported usage.
 if(!Array.isArray(points)||!points.length||points.length>80)throw Error('Point budget exceeded');
 stage='capacity';
 const capacity=await db.prepare("SELECT id FROM v50_weather WHERE id='current'").all();
 const bytes=capacity.meta?.size_after;
 if(!Number.isSafeInteger(bytes)||bytes<=0)return {status:'storage-unknown'};
 if(bytes>=398000000)return {status:'storage-limit'};
 const maxReserve=points.length*4;
 stage='shared-provider-guard';
 const guard=await checkSharedProvider(env,db,now,env.V50_SINGLE_PROVIDER==='true'?points.length*2:maxReserve);
 if(guard.status!=='shared-budget-pass')return guard;
 stage='model-publication';
 const meta=await metadata({now});
 if(meta.cooldownUntil>now){
  const snapshot={...previous,lastAttemptAt:now,cooldownUntil:Math.max(previous.cooldownUntil,meta.cooldownUntil),lastError:'Model metadata HTTP 429; no forecast fetched'};
  const write=await db.prepare("UPDATE v50_weather SET payload=?,updated_at=? WHERE id='current' AND EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?)").bind(JSON.stringify(snapshot),Date.now(),owner).run();
  if(write.meta.changes!==1)throw Error('Refresh lock lost');
  return {status:'metadata-rate-limited',until:snapshot.cooldownUntil,providerForecastCalls:0};
 }
 const modelPlan=planModelRefresh(previous,meta.domains,now);
 if(modelPlan.status!=='new-model-update'){console.log('Model publication guard',JSON.stringify({decisions:modelPlan.decisions,metadata:meta.status,providerForecastCalls:0}));return {status:modelPlan.status,decisions:modelPlan.decisions};}
 // Each updated model costs two weighted units per coordinate. Unchanged models are not requested.
 modelPlan.models=modelPlan.models.filter(m=>due.includes(m));
 if(!modelPlan.models.length)return {status:'not-due'};
 let ceiling=PREVIEW_RESERVED_LIMIT;
 if(guard.mode==='single-provider'){
  const args={now,used:guard.reserved,pointCount:points.length,models:modelPlan.models,lastEcmwfFetched:previous.modelFetchedAt?.ecmwf_ifs,scheduled:env.V50_SCHEDULE_ENABLED==='true'};
  let allocation=allocateCoreBudget(args);
  // Decode the existing offshore checkpoint only when the conservative hold
  // would refuse a requested model. Never release a hold on missing evidence.
  if(allocation.models.length<modelPlan.models.length&&args.scheduled){
   try{
    const prior=await db.prepare("SELECT * FROM v50_offshore_supplement WHERE id='current'").first();
    const supplement=prior?JSON.parse(await decodeSnapshot(prior)):null;
    allocation=allocateCoreBudget({...args,lastOffshoreAttempt:supplement?.lastAttemptAt});
   }catch{/* keep conservative hold */}
  }
  console.log('Preview quota allocation',JSON.stringify({used:guard.reserved,requested:modelPlan.models,...allocation}));
  if(!allocation.models.length)return {status:allocation.status,quotaPolicy:allocation,providerForecastCalls:0};
  modelPlan.models=allocation.models;
  ceiling=allocation.ceiling;
 }
 const reserve=points.length*2*modelPlan.models.length;
 const day=new Date(now).toISOString().slice(0,10);
 stage='quota';
 // Same lease and atomic ledger as offshore. The lower ceiling applies only
 // to core requests; offshore retains the original hard 3000-unit ceiling.
 const q=await db.prepare("INSERT INTO v50_quota(day,reserved) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET reserved=reserved+excluded.reserved WHERE reserved+excluded.reserved<=?").bind(day,reserve,ceiling).run();
 if(q.meta.changes!==1)return {status:'quota'};
 stage='provider';
 const candidate=await collect(points,previous,{now,refreshIntervalMs,modelPlan});
 const snapshot=!candidate.records.some(p=>Object.keys(p.models||{}).length)&&previous.records.some(p=>Object.keys(p.models||{}).length)?{...previous,lastAttemptAt:candidate.lastAttemptAt,cooldownUntil:candidate.cooldownUntil,lastError:candidate.lastError,requests:candidate.requests,locations:candidate.locations,modelDiagnostics:candidate.modelDiagnostics}:candidate;
 stage='persist';
 const payload=JSON.stringify(snapshot);
 if(new TextEncoder().encode(payload).length>1500000)throw Error('Snapshot exceeds safe row budget');
 const write=await db.prepare("UPDATE v50_weather SET payload=?,updated_at=? WHERE id='current' AND EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?)").bind(payload,Date.now(),owner).run();
 if(write.meta.changes!==1)throw Error('Refresh lock lost');
 // Current JSON remains authoritative for backwards-compatible cooldown and reads.
 const compression=await storeCompressedSnapshot(db,payload,owner);
 const archive=await archiveCurrent(db,payload,owner);
 return {status:'stored',records:snapshot.records.length,cooldownUntil:snapshot.cooldownUntil,compression,archive};
 }catch(e){e.stage=stage;throw e;}finally{await db.prepare("DELETE FROM v50_lock WHERE id='refresh' AND owner=?").bind(owner).run();}
 }

async function withCompressionLock(env){
 const db=env.V50_CACHE,now=Date.now(),owner=crypto.randomUUID();
 // When upstream refresh is disabled, an expired execution cannot renew its lease.
 // Preserve active leases; expose expiry to the acceptance report rather than force-unlock.
 const lock=await db.prepare("INSERT INTO v50_lock(id,expires_at,owner) VALUES('refresh',?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?").bind(now+3600000,owner,now).run();
 if(lock.meta.changes!==1){const active=await db.prepare("SELECT expires_at FROM v50_lock WHERE id='refresh'").first();return {status:'locked',expiresAt:active?.expires_at??null,retryAfterMs:Math.max(0,(active?.expires_at??now)-now)};}
 try{
  const row=await db.prepare("SELECT payload FROM v50_weather WHERE id='current'").first();
  if(!row)throw Error('No snapshot');
  const snapshot=JSON.parse(row.payload);
  if(!snapshot.records?.length||!Number.isFinite(snapshot.fetchedAt))return {status:'blocked-no-snapshot'};
  const compressed=await storeCompressedSnapshot(db,row.payload,owner);
  const archive=await archiveCurrent(db,row.payload,owner);
  return {...compressed,archive};
 }finally{await db.prepare("DELETE FROM v50_lock WHERE id='refresh' AND owner=?").bind(owner).run();}
}

// Cron uses the last validated grid; existing lock, daily quota, cooldown and 6h
// freshness rules remain authoritative. A retry of the same scheduled time is inert.
export async function runScheduledRefresh(env,scheduledAt,{now=Date.now(),refresh=refreshLocked,clock=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(env.V50_SCHEDULE_ENABLED!=='true'||env.V50_REFRESH_ENABLED!=='true')return {status:'disabled'};
 if(!Number.isFinite(scheduledAt)||scheduledAt>now||now-scheduledAt>3600000)return {status:'invalid-or-delayed-event'};
 const db=env.V50_CACHE;if(!db)throw Error('Missing preview D1');
 const claim=await db.prepare("INSERT INTO v50_schedule_runs(scheduled_at,started_at,status) VALUES(?,?,'started') ON CONFLICT(scheduled_at) DO NOTHING").bind(scheduledAt,now).run();
 if(claim.meta.changes!==1)return {status:'duplicate'};
 let status='error',fetchedAt=null;
 try{
  const row=await db.prepare("SELECT payload FROM v50_weather WHERE id='current'").first();
  if(!row)throw Error('No independent snapshot');
  const prior=JSON.parse(row.payload);
  const points=(prior.records??[]).map(p=>[p.lat,p.lon]);
  if(points.length!==80||new Set(points.map(p=>p.join(','))).size!==80||points.some(p=>!p.every(Number.isFinite)||p[0]<15||p[0]>32||p[1]<110||p[1]>135))throw Error('Invalid previous grid; no upstream request');
  let effectiveNow=now;
  let result=await refresh(env,points,effectiveNow);
  // A previous hourly lease can expire milliseconds after the next cron.
  // Retry only a refused lock acquisition, once, after its known expiry.
  // An active/unknown lease is never removed or shortened; refresh rechecks
  // quota, cooldown, actual ownership and source publication as usual.
  const remaining=result.expiresAt-clock();
  if(result.status==='locked'&&Number.isFinite(result.expiresAt)&&remaining>=-15000&&remaining<=15000){
   await sleep(Math.max(0,remaining)+100);
   effectiveNow=clock();
   if(effectiveNow>=result.expiresAt&&effectiveNow>=scheduledAt&&effectiveNow-scheduledAt<=3600000){
    console.log('Scheduled refresh retry after lease expiry',JSON.stringify({scheduledAt,expiresAt:result.expiresAt,retryAt:effectiveNow}));
    result=await refresh(env,points,effectiveNow);
   }
  }
  if(result.status==='stored'){
   fetchedAt=result.archive?.fetchedAt??null;
   const current=JSON.parse((await db.prepare("SELECT payload FROM v50_weather WHERE id='current'").first()).payload);
   const complete=current.records?.length===80&&current.records.every(p=>['ecmwf_ifs','gfs_seamless'].every(m=>p.models?.[m]?.hourly?.time?.length&&Number.isFinite(p.models[m].v50FetchedAt??current.fetchedAt)&&effectiveNow-(p.models[m].v50FetchedAt??current.fetchedAt)<=43200000&&(p.models[m].v50FetchedAt??current.fetchedAt)<=effectiveNow));
   status=complete&&Number.isFinite(fetchedAt)&&fetchedAt>=effectiveNow&&result.archive?.status==='real-prospective-archive-pass'?'scheduled-stored-fresh':'scheduled-stored-partial-or-retained';
  }else status='scheduled-'+result.status;
  return {status,fetchedAt};
 }catch(e){console.error('Scheduled V5 refresh failed',String(e.message||e).slice(0,200));throw e;}
 finally{
  await db.prepare("UPDATE v50_schedule_runs SET status=?,fetched_at=? WHERE scheduled_at=?").bind(status,fetchedAt,scheduledAt).run();
  await db.prepare("DELETE FROM v50_schedule_runs WHERE scheduled_at NOT IN (SELECT scheduled_at FROM v50_schedule_runs ORDER BY scheduled_at DESC LIMIT 32)").run();
 }
}

 // Manual read-only ingestion of the existing production cache; never calls a weather provider.
 export async function archiveSharedCache(env,now=Date.now(),fetcher=fetch){
 const response=await fetcher('https://raw.githubusercontent.com/tallahassee7788/Taiwan-FireCloud-AI/main/frontend/weather/forecast.json',{signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('Shared cache HTTP '+response.status);
 const raw=await response.text();if(raw.length>12000000)throw Error('Shared cache exceeds input bound');
 const j=JSON.parse(raw);
 if(!Number.isFinite(j.fetched)||j.fetched>now||now-j.fetched>43200000||!Array.isArray(j.points)||!Array.isArray(j.data)||j.points.length!==j.data.length||!j.points.length||j.points.length>1000)return {status:'blocked-invalid-shared-cache'};
 const records=[];const seen=new Set();
 for(let i=0;i<j.points.length;i++){
 const p=j.points[i],v=j.data[i];
 if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<15||p[0]>32||p[1]<110||p[1]>135||!v?.hourly?.time?.length||v.utc_offset_seconds!==28800)continue;
 const key=p.join(',');if(seen.has(key))continue;seen.add(key);
 records.push({lat:p[0],lon:p[1],models:{shared_unattributed:v}});
 }
 if(!records.length)return {status:'blocked-empty-shared-cache'};
 const db=env.V50_CACHE,owner=crypto.randomUUID();
 const lock=await db.prepare("INSERT INTO v50_lock(id,expires_at,owner) VALUES('shared-archive',?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?").bind(now+3600000,owner,now).run();
 if(lock.meta.changes!==1)return {status:'locked'};
 try{
 const payload=JSON.stringify({fetchedAt:j.fetched,source:'shared-unattributed',records});
 // Separate shared archive preserves the independent baseline and formal pairing schema.
 await db.prepare("CREATE TABLE IF NOT EXISTS v50_shared_archive (fetched_at INTEGER PRIMARY KEY, available_at INTEGER NOT NULL, parts INTEGER NOT NULL, records INTEGER NOT NULL, sha256 TEXT NOT NULL)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS v50_shared_archive_parts (fetched_at INTEGER NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, original_bytes INTEGER NOT NULL, compressed_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, PRIMARY KEY(fetched_at,part))").run();
 const capacity=await db.prepare("SELECT id FROM v50_weather WHERE id='current'").all();
 if(!Number.isSafeInteger(capacity.meta?.size_after)||capacity.meta.size_after>=390000000)return {status:'blocked-capacity'};
 const bytes=new TextEncoder().encode(payload);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 const prior=await db.prepare("SELECT * FROM v50_shared_archive WHERE fetched_at=?").bind(j.fetched).first();
 if(prior&&prior.sha256!==digest)throw Error('Shared timestamp content conflict');
 const parts=[];
 // Split on Unicode code points so every compressed part is independently valid UTF-8.
 const decoder=new TextDecoder('utf-8',{fatal:true});
 for(let start=0;start<bytes.length;){
 let end=Math.min(start+500000,bytes.length);
 while(end<bytes.length&&(bytes[end]&192)===128)end--;
 if(end<=start)throw Error('Invalid UTF-8 chunk boundary');
 parts.push(decoder.decode(bytes.subarray(start,end)));start=end;
 }
 if(parts.length>32)throw Error('Shared archive part budget exceeded');
 if(!prior){
 for(let i=0;i<parts.length;i++){
 const c=await encodeSnapshot(parts[i]);
 await db.prepare("INSERT INTO v50_shared_archive_parts(fetched_at,part,data,original_bytes,compressed_bytes,sha256) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM v50_lock WHERE id='shared-archive' AND owner=?) ON CONFLICT(fetched_at,part) DO UPDATE SET data=excluded.data,original_bytes=excluded.original_bytes,compressed_bytes=excluded.compressed_bytes,sha256=excluded.sha256").bind(j.fetched,i,c.data,c.originalBytes,c.compressedBytes,c.sha256,owner).run();
 }
 }
 const rows=(await db.prepare("SELECT * FROM v50_shared_archive_parts WHERE fetched_at=? ORDER BY part").bind(j.fetched).all()).results;
 if(rows.length!==parts.length)throw Error('Shared archive incomplete');
 for(let i=0;i<rows.length;i++)if(rows[i].part!==i||await decodeSnapshot(rows[i])!==parts[i])throw Error('Shared archive roundtrip mismatch');
 await db.prepare("INSERT INTO v50_shared_archive(fetched_at,available_at,parts,records,sha256) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM v50_lock WHERE id='shared-archive' AND owner=?) ON CONFLICT(fetched_at) DO NOTHING").bind(j.fetched,Date.now(),parts.length,records.length,digest,owner).run();
 const manifest=await db.prepare("SELECT * FROM v50_shared_archive WHERE fetched_at=?").bind(j.fetched).first();
 if(!manifest||manifest.sha256!==digest)throw Error('Shared archive manifest missing');
 await db.prepare("DELETE FROM v50_shared_archive_parts WHERE fetched_at IN (SELECT fetched_at FROM v50_shared_archive WHERE available_at<?) AND EXISTS(SELECT 1 FROM v50_lock WHERE id='shared-archive' AND owner=?)").bind(now-21*86400000,owner).run();
 await db.prepare("DELETE FROM v50_shared_archive WHERE available_at<? AND EXISTS(SELECT 1 FROM v50_lock WHERE id='shared-archive' AND owner=?)").bind(now-21*86400000,owner).run();
 return {status:'shared-archive-roundtrip-pass',records:records.length,providerCalls:0,parts:parts.length,originalBytes:bytes.length,compressedBytes:rows.reduce((n,r)=>n+r.compressed_bytes,0),sha256:digest,availableAt:manifest.available_at};
 }finally{await db.prepare("DELETE FROM v50_lock WHERE id='shared-archive' AND owner=?").bind(owner).run();}
 }

export async function runSharedScheduledArchive(env,scheduledAt,{now=Date.now(),archive=archiveSharedCache}={}){
 if(env.V50_SHARED_SCHEDULE_ENABLED!=='true')return {status:'disabled'};
 if(!Number.isFinite(scheduledAt)||scheduledAt>now||now-scheduledAt>3600000)return {status:'invalid-or-delayed-event'};
 const db=env.V50_CACHE;
 await db.prepare("CREATE TABLE IF NOT EXISTS v50_shared_schedule (scheduled_at INTEGER PRIMARY KEY,status TEXT NOT NULL,available_at INTEGER)").run();
 const claim=await db.prepare("INSERT INTO v50_shared_schedule VALUES(?,'started',NULL) ON CONFLICT(scheduled_at) DO NOTHING").bind(scheduledAt).run();
 if(claim.meta.changes!==1)return {status:'duplicate'};
 let status='error',availableAt=null;
 try{const result=await archive(env,now);status=result.status;availableAt=result.availableAt??null;return {status,availableAt,providerCalls:0};}
 finally{await db.prepare("UPDATE v50_shared_schedule SET status=?,available_at=? WHERE scheduled_at=?").bind(status,availableAt,scheduledAt).run();await db.prepare("DELETE FROM v50_shared_schedule WHERE scheduled_at<?").bind(now-7*86400000).run();}
}


