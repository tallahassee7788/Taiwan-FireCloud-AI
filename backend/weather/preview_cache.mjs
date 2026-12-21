import {fields,validate,preferredModels} from './preview_model.mjs';
import {distanceKm} from './preview_path_lookup.mjs';
const validValue=(f,v)=>Number.isFinite(v)&&v>=0&&(!f.startsWith('cloud_cover')&&f!=='relative_humidity_2m'||v<=100);
const validHours=row=>row?.hourly?.time?.filter((t,i)=>fields.every(f=>validValue(f,row.hourly[f]?.[i]))).length||0;
const coordinateValid=(row,p)=>[row?.latitude,row?.longitude].every(Number.isFinite)&&Math.abs(row.latitude)<=90&&Math.abs(row.longitude)<=180&&distanceKm(p,{lat:row.latitude,lon:row.longitude})<=35;
const usable=(row,p)=>validate(row)&&coordinateValid(row,p)&&(row.utc_offset_seconds===undefined||row.utc_offset_seconds===28800)&&validHours(row)>0;
// Hourly cron starts can drift by milliseconds. Never shorten provider cooldowns.
export function duePreviewModels(previous,now,interval){
 return preferredModels.filter(m=>{
  const fetched=previous?.modelFetchedAt?.[m];
  const attempted=previous?.modelAttemptAt?.[m];
  const last=Math.max(Number.isFinite(fetched)?fetched:0,Number.isFinite(attempted)?attempted:
    Number.isFinite(fetched)?0:(previous?.lastAttemptAt??previous?.fetchedAt??0));
  return !last||now-last>=interval-30000;
 });
}
// Default remains six hours for existing callers; the guarded Worker may request a shorter interval.
export async function collectPreview(points,{previous=null,now=Date.now(),fetcher=fetch,refreshIntervalMs=6*3600000,modelPlan=null}={}){
 if(![3600000,21600000].includes(refreshIntervalMs))throw Error('Invalid refresh interval');
 if(!Array.isArray(points)||!points.length||points.length>80||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw Error('Invalid bounded point list');
 const requested=modelPlan?modelPlan.models:preferredModels;
 if(!Array.isArray(requested)||!requested.length||new Set(requested).size!==requested.length||requested.some(m=>!preferredModels.includes(m)||modelPlan&&!modelPlan.publications?.[m]))throw Error('Invalid model publication plan');
 const samePoints=previous?.records?.length===points.length&&points.every(([lat,lon],i)=>previous.records[i].lat===lat&&previous.records[i].lon===lon);
 if(previous?.cooldownUntil>now)return previous;
 if(modelPlan&&!requested.every(m=>duePreviewModels(previous,now,refreshIntervalMs).includes(m)))return previous;
 if(!modelPlan&&Number.isFinite(previous?.lastAttemptAt)&&previous.lastAttemptAt<=now&&now-previous.lastAttemptAt<refreshIntervalMs)return previous;
 if(!modelPlan&&samePoints&&previous?.fetchedAt>now-refreshIntervalMs&&previous?.fetchedAt<=now&&previous.records.every(p=>preferredModels.every(model=>usable(p.models?.[model],p))))return previous;
 const records=points.map(([lat,lon])=>({lat,lon,models:{}}));
 const complete=row=>row&&validHours(row)===row.hourly.time.length;
 let requests=0,locations=0,providerError=null; const modelDiagnostics={};
 const finish=(error=null,cooldownUntil=0)=>{
  if(modelPlan){
   // Commit only complete per-model grids. Do not merge partial rows and label the
   // entire model fresh. A model without a new run is copied only while its own cache is fresh.
   const modelAttemptAt={...previous?.modelAttemptAt};
   for(const m of preferredModels){
    if(modelDiagnostics[m]?.attempted>0)modelAttemptAt[m]=now;
    else modelAttemptAt[m]??=previous?.modelFetchedAt?.[m]??previous?.lastAttemptAt??previous?.fetchedAt??0;
   }
   const attempts={...previous?.modelRunAttempts},publications={...previous?.modelRunPublications},modelFetchedAt={};
   for(const model of requested)if(modelDiagnostics[model]?.attempted>0)attempts[model]=modelPlan.publications[model];
   const updated=requested.filter(model=>records.every(p=>usable(p.models[model],p)));
   if(!updated.length)return {...previous,lastAttemptAt:now,cooldownUntil,lastError:error||'New run did not produce a complete model grid; retained prior snapshot',requests,locations,modelDiagnostics,modelAttemptAt,modelRunAttempts:attempts};
   const oldByKey=new Map((previous?.records||[]).map(p=>[p.lat+','+p.lon,p]));
   for(const model of preferredModels){
    if(updated.includes(model)){
     modelFetchedAt[model]=now;publications[model]=modelPlan.publications[model];
     for(const p of records)p.models[model]={...p.models[model],v50FetchedAt:now};
    }else{
     const oldAt=previous?.modelFetchedAt?.[model]??previous?.fetchedAt;
     const retained=records.map(p=>{
      const row=oldByKey.get(p.lat+','+p.lon)?.models?.[model];
      const fetchedAt=Object.hasOwn(row??{},'v50FetchedAt')?row.v50FetchedAt:oldAt;
      if(!usable(row,p)||!Number.isFinite(fetchedAt)||fetchedAt>now||now-fetchedAt>6*3600000)return null;
      return {...row,v50FetchedAt:fetchedAt};
     });
     const reuse=retained.every(Boolean);
     records.forEach((p,i)=>{
      delete p.models[model];
      if(reuse)p.models[model]=retained[i];
     });
     if(reuse)modelFetchedAt[model]=Math.min(...retained.map(row=>row.v50FetchedAt));
     else delete publications[model];
    }
   }
   return {records,fetchedAt:now,lastAttemptAt:now,cooldownUntil,lastError:error,requests,locations,modelDiagnostics,modelFetchedAt,modelAttemptAt,modelRunAttempts:attempts,modelRunPublications:publications,updatedModels:updated};
  }
 const count=records.filter(p=>Object.keys(p.models).length).length;
 const byKey=new Map(records.map(p=>[p.lat+','+p.lon,p]));
 const common=(previous?.records||[]).filter(p=>byKey.has(p.lat+','+p.lon)&&Object.keys(p.models||{}).length);
 const lostCommon=common.some(p=>preferredModels.some(model=>{
  const old=p.models?.[model],next=byKey.get(p.lat+','+p.lon).models[model];
  return usable(old,p)&&(!usable(next,p)||validHours(next)<validHours(old));
 }));
 if((samePoints||lostCommon)&&previous?.records?.some(p=>Object.keys(p.models).length)&&(lostCommon||count<previous.records.filter(p=>Object.keys(p.models).length).length)&&Number.isFinite(previous.fetchedAt)&&previous.fetchedAt<=now&&now-previous.fetchedAt<=12*3600000){return {...previous,lastAttemptAt:now,cooldownUntil,lastError:error||'Partial refresh: retained more complete previous snapshot',requests,locations,modelDiagnostics};}
 return {...(count?{records,fetchedAt:now}:samePoints?previous||{records:[]}:{records:[]}),lastAttemptAt:now,cooldownUntil,lastError:error,requests,locations,modelDiagnostics};
 };
 for(const model of requested){
  const diag=modelDiagnostics[model]={accepted:0,attempted:0,reason:null};
  const missing=records.filter(p=>!complete(p.models[preferredModels[0]]));
  // All 80 points fit the existing reservation of 4 units per point. Prioritize GFS fallback where ECMWF failed.
  const pending=model===preferredModels[0]?records:[...missing,...records.filter(p=>!missing.includes(p))];
  for(let i=0;i<pending.length;){
   const batch=pending.slice(i,i===0?1: i+10);i+=batch.length;
   const q=new URLSearchParams({latitude:batch.map(p=>p.lat).join(','),longitude:batch.map(p=>p.lon).join(','),models:model,hourly:fields.join(','),forecast_days:'3',timezone:'Asia/Taipei'});
   let r;requests++;locations+=batch.length;diag.attempted+=batch.length;
   try{r=await fetcher('https://api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(30000)});}catch(e){diag.reason='transport: '+String(e?.name||'error');providerError=model+' '+diag.reason;break;}
   if(r.status===429){
    diag.reason='HTTP 429';diag.httpStatus=429;try{diag.responseDetail=(await r.text()).slice(0,500);}catch{}
    const raw=r.headers?.get?.('Retry-After');
    const delay=raw&&/^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:NaN;
    return finish('HTTP 429 '+model,now+(Number.isFinite(delay)&&delay>0?Math.max(60000,delay):86400000));
   }
   if(!r.ok){let detail='';try{detail=(await r.text()).slice(0,500);}catch{}diag.httpStatus=r.status;diag.responseDetail=detail;diag.reason='HTTP '+r.status;providerError=diag.reason+' '+model;break;}
   let j;try{j=await r.json();}catch{diag.reason='invalid JSON';providerError=model+' '+diag.reason;break;}const rows=Array.isArray(j)?j:[j];
   if(rows.length!==batch.length){diag.reason='row count mismatch';providerError=model+' '+diag.reason;break;}
   let accepted=0;
   rows.forEach((row,k)=>{const p=batch[k];if(usable(row,p)){p.models[model]=row;accepted++;}});
   diag.accepted+=accepted;
   if(!accepted){diag.reason='no usable rows';diag.fields=Object.fromEntries(fields.map(f=>[f,rows[0]?.hourly?.[f]?.filter?.(Number.isFinite)?.length||0]));diag.coordinateValid=coordinateValid(rows[0],batch[0]);diag.validHours=validHours(rows[0]);providerError=model+' '+diag.reason;break;}
  }
 }
 return finish(providerError||(records.some(p=>Object.keys(p.models).length)?null:'No valid model data'));
}
