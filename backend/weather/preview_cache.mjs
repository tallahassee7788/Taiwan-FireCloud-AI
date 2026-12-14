import {fields,validate,preferredModels} from './preview_model.mjs';
export async function collectPreview(points,{previous=null,now=Date.now(),fetcher=fetch}={}){
 if(!Array.isArray(points)||!points.length||points.length>80||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw Error('Invalid bounded point list');
 const samePoints=previous?.records?.length===points.length&&points.every(([lat,lon],i)=>previous.records[i].lat===lat&&previous.records[i].lon===lon);
 if(previous?.cooldownUntil>now)return previous;
 if(Number.isFinite(previous?.lastAttemptAt)&&previous.lastAttemptAt<=now&&now-previous.lastAttemptAt<6*3600000)return previous;
 if(samePoints&&previous?.fetchedAt>now-6*3600000&&previous.fetchedAt<=now)return previous;
 const records=points.map(([lat,lon])=>({lat,lon,models:{}}));
 for(const model of preferredModels){
  const q=new URLSearchParams({latitude:points.map(p=>p[0]).join(','),longitude:points.map(p=>p[1]).join(','),models:model,hourly:fields.join(','),forecast_days:'3',timezone:'Asia/Taipei'});
  let r;try{r=await fetcher('https://api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(30000)});}catch{continue;}
  if(r.status===429)return {...(records.some(p=>Object.keys(p.models).length)?{records,fetchedAt:now}:previous||{records:[]}),lastAttemptAt:now,cooldownUntil:now+24*3600000,lastError:'HTTP 429'};
  if(!r.ok)continue;
  let j;try{j=await r.json();}catch{continue;}const rows=Array.isArray(j)?j:[j];
  if(rows.length!==points.length)continue;
  rows.forEach((row,i)=>{if(validate(row)&&Math.abs(row.latitude-points[i][0])<.5&&Math.abs(row.longitude-points[i][1])<.5)records[i].models[model]=row;});
  if(records.every(p=>p.models[model]&&fields.every(f=>p.models[model].hourly[f].every(Number.isFinite))))break;
 }
 return records.some(p=>Object.keys(p.models).length)?{fetchedAt:now,records,cooldownUntil:0,lastAttemptAt:now}:{...(samePoints?previous:{records:[]}),lastAttemptAt:now,lastError:'No valid model data'};
}
