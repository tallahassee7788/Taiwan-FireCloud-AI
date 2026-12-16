import {fields,validate,preferredModels} from './preview_model.mjs';
export async function collectPreview(points,{previous=null,now=Date.now(),fetcher=fetch}={}){
 if(!Array.isArray(points)||!points.length||points.length>80||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw Error('Invalid bounded point list');
 const samePoints=previous?.records?.length===points.length&&points.every(([lat,lon],i)=>previous.records[i].lat===lat&&previous.records[i].lon===lon);
 if(previous?.cooldownUntil>now)return previous;
 if(Number.isFinite(previous?.lastAttemptAt)&&previous.lastAttemptAt<=now&&now-previous.lastAttemptAt<6*3600000)return previous;
 if(samePoints&&previous?.fetchedAt>now-6*3600000&&previous?.fetchedAt<=now&&previous.records.every(p=>Object.keys(p.models).length))return previous;
 const records=points.map(([lat,lon])=>({lat,lon,models:{}}));
 const complete=row=>row&&fields.every(f=>row.hourly[f].every(Number.isFinite));
 let requests=0,locations=0,providerError=null;
 const finish=(error=null,cooldownUntil=0)=>{
 const count=records.filter(p=>Object.keys(p.models).length).length;
 const byKey=new Map(records.map(p=>[p.lat+','+p.lon,p]));
 const common=(previous?.records||[]).filter(p=>byKey.has(p.lat+','+p.lon)&&Object.keys(p.models||{}).length);
 const lostCommon=common.some(p=>!Object.keys(byKey.get(p.lat+','+p.lon).models).length);
 if((samePoints||lostCommon)&&previous?.records?.some(p=>Object.keys(p.models).length)&&(lostCommon||count<previous.records.filter(p=>Object.keys(p.models).length).length)&&Number.isFinite(previous.fetchedAt)&&previous.fetchedAt<=now&&now-previous.fetchedAt<=12*3600000){return {...previous,lastAttemptAt:now,cooldownUntil,lastError:error||'Partial refresh: retained more complete previous snapshot',requests,locations};}
 return {...(count?{records,fetchedAt:now}:samePoints?previous||{records:[]}:{records:[]}),lastAttemptAt:now,cooldownUntil,lastError:error,requests,locations};
 };
 for(const model of preferredModels){
  const missing=records.filter(p=>!complete(p.models[preferredModels[0]]));
  // All 80 points fit the existing reservation of 4 units per point. Prioritize GFS fallback where ECMWF failed.
  const pending=model===preferredModels[0]?records:[...missing,...records.filter(p=>!missing.includes(p))];
  for(let i=0;i<pending.length;){
   const batch=pending.slice(i,i===0?1: i+10);i+=batch.length;
   const q=new URLSearchParams({latitude:batch.map(p=>p.lat).join(','),longitude:batch.map(p=>p.lon).join(','),models:model,hourly:fields.join(','),forecast_days:'3',timezone:'Asia/Taipei'});
   let r;requests++;locations+=batch.length;
   try{r=await fetcher('https://api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(30000)});}catch{break;}
   if(r.status===429){
    const raw=r.headers?.get?.('Retry-After');
    const delay=raw&&/^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:NaN;
    return finish('HTTP 429 '+model,now+(Number.isFinite(delay)&&delay>0?Math.max(60000,delay):86400000));
   }
   if(!r.ok){providerError='HTTP '+r.status+' '+model;break;}
   let j;try{j=await r.json();}catch{break;}const rows=Array.isArray(j)?j:[j];
   if(rows.length!==batch.length)break;
   let accepted=0;
   rows.forEach((row,k)=>{const p=batch[k];if(validate(row)&&Math.abs(row.latitude-p.lat)<.5&&Math.abs(row.longitude-p.lon)<.5){p.models[model]=row;accepted++;}});
   if(!accepted)break;
  }
 }
 return finish(providerError||(records.some(p=>Object.keys(p.models).length)?null:'No valid model data'));
}
