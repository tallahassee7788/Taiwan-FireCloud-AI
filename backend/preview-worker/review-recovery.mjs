// Recovery is only invoked for server-reviewed preview observations.
import {candidateObservation,decodeCandidateFeature} from './candidate-features.mjs';
import {observationIdentity} from './forecast-evidence.mjs';
import {validHistorical} from './learning-audit.mjs';
import {encodeSnapshot,decodeSnapshot} from './compression.mjs';
import {fields,selectForecastAt} from '../weather/preview_model.mjs';
import {distanceKm} from '../weather/preview_path_lookup.mjs';
const day=t=>new Date(t+28800000).toISOString().slice(0,10);
const parse=s=>{try{return JSON.parse(s)}catch{return null}};
const local=t=>new Date(t+28800000).toISOString().slice(0,16);
export function historicalWeather(o,records){
 const seen=new Set(),nodes=[];
 for(const models of records){
  const e=models.ecmwf_ifs,g=models.gfs_seamless;
  if(![e,g].every(r=>r?.utc_offset_seconds===28800&&Number.isFinite(r.latitude)&&Number.isFinite(r.longitude)))continue;
  const id=[e.latitude,e.longitude,g.latitude,g.longitude].join(',');
  if(seen.has(id))continue;
  const km=Math.max(...[e,g].map(r=>distanceKm(o,{lat:r.latitude,lon:r.longitude})));
  if(!(km>=0&&km<50))continue;
  const v=selectForecastAt(models,local(o.observedAt));
  if(v?.fusion!=='ecmwf80-gfs20'||!fields.every(k=>Number.isFinite(v.values[k])&&v.values[k]>=0&&(['visibility','precipitation'].includes(k)||v.values[k]<=100)))continue;
  seen.add(id);nodes.push({km,v:v.values});
 }
 nodes.sort((a,b)=>a.km-b.km);
 if(!nodes.length||nodes[0].km>15&&nodes.length<2)return null;
 nodes.splice(nodes[0].km<=5?1:4);
 const max=nodes.at(-1).km,w=nodes.map(n=>1/Math.max(1,n.km)**2),sum=w.reduce((a,b)=>a+b,0);
 return {source:'historical-forecast-api',formalTrainingEligible:false,gridCount:nodes.length,maxDistanceKm:max,spatialWeight:max<=5?1:max<=15?.9:max<=25?.7:max<=35?.4:.2,fields:Object.fromEntries(fields.map(k=>[k,nodes.reduce((s,n,i)=>s+n.v[k]*w[i],0)/sum]))};
}
export async function restoreEvidence(db,states,now){
 const missing=states.filter(s=>!s.best&&s.o.reviewId);
 if(!missing.length)return;
 const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('v50_observation_candidates','v50_candidate_weather_features','v50_historical_research_pairs')").all()).results.map(x=>x.name));
 if(!tables.has('v50_observation_candidates'))return;
 for(let i=0;i<missing.length;i+=40){
  const batch=missing.slice(i,i+40);
  const features=tables.has('v50_candidate_weather_features'),history=tables.has('v50_historical_research_pairs');
  const rows=(await db.prepare('SELECT o.*'+(history?',h.payload AS hist':'')+(features?',f.data,f.original_bytes,f.compressed_bytes,f.sha256,f.archive_sha256':'')+' FROM v50_observation_candidates o '+(features?'LEFT JOIN v50_candidate_weather_features f ON o.id=f.id ':'')+(history?'LEFT JOIN v50_historical_research_pairs h ON h.id=o.id ':'')+'WHERE o.id IN ('+batch.map(()=>'?').join(',')+')').bind(...batch.map(s=>s.o.reviewId)).all()).results;
  for(const s of batch){
   const r=rows.find(r=>r.id===s.o.reviewId);
   if(!r)continue;
   const c=candidateObservation(r,now);
   if(!c||c.lat!==s.o.lat||c.lon!==s.o.lon||c.period!==s.o.period||Math.floor(c.observedAt/60000)!==Math.floor(s.o.observedAt/60000))continue;
   // Never import a candidate label. Reuse only independently validated weather at an exact timestamp.
   if(r.data&&observationIdentity(c)===observationIdentity(s.o)){
    try{s.best=await decodeCandidateFeature(r,c)}catch{s.corrupt=true}
    if(s.best){s.prior=true;s.recovered=true;continue}
   }
   const h=parse(r.hist);
   if(validHistorical(h,parse(r.payload)))s.research={...h,formalTrainingEligible:false};
  }
 }
}
async function grids(db,date,points,now,fetcher){
 const owner=crypto.randomUUID(),lock=await db.prepare("INSERT INTO v50_lock(id,expires_at,owner) VALUES('refresh',?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?").bind(now+90000,owner,now).run();
 if(lock.meta.changes!==1)return {status:'busy'};
 try{
  const current=parse((await db.prepare("SELECT payload FROM v50_weather WHERE id='current'").first())?.payload);
  if(!Number.isFinite(current?.cooldownUntil)||current.cooldownUntil>now)return {status:'cooldown'};
  // One small research batch per UTC day. Leave the rest of the quota for live forecasts.
  const utc=new Date(now).toISOString().slice(0,10);
  const gate=await db.prepare("INSERT INTO v50_lock(id,expires_at,owner) VALUES('historical-limit',?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?").bind(Date.parse(utc+'T00:00Z')+86400000,owner,now).run();
  if(gate.meta.changes!==1)return {status:'daily-limit'};
  const q=await db.prepare("INSERT INTO v50_quota(day,reserved) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET reserved=reserved+excluded.reserved WHERE reserved+excluded.reserved<=2400").bind(utc,points.length*4).run();
  if(q.meta.changes!==1)return {status:'quota'};
  const records=points.map(()=>({}));
  for(const model of ['ecmwf_ifs','gfs_seamless']){
   const params=new URLSearchParams({latitude:points.map(p=>p[0]).join(','),longitude:points.map(p=>p[1]).join(','),models:model,hourly:fields.join(','),timezone:'Asia/Taipei',start_date:date,end_date:date});
   const res=await fetcher('https://historical-forecast-api.open-meteo.com/v1/forecast?'+params,{redirect:'error',signal:AbortSignal.timeout(11000)});
   if(!res.ok)return {status:res.status===429?'quota':'unavailable'};
   const v=await res.json(),rows=Array.isArray(v)?v:[v];
   if(rows.length!==points.length)return {status:'unavailable'};
   rows.forEach((r,i)=>{records[i][model]=r});
  }
  return {records,status:'checked'};
 }finally{await db.prepare("DELETE FROM v50_lock WHERE id='refresh' AND owner=?").bind(owner).run()}
}
export async function replay(db,states,now,external=false,fetcher=fetch){
 const pending=states.filter(s=>!s.best&&s.o.reviewId);
 const result={restored:states.filter(s=>s.recovered).length,research:0,ids:[],status:'cached'};
 if(!pending.length)return result;
 try{
  if(!external&&!(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='v50_review_replay'").first()))return result;
  if(external)await db.prepare('CREATE TABLE IF NOT EXISTS v50_review_replay(id TEXT PRIMARY KEY,data TEXT NOT NULL,original_bytes INTEGER NOT NULL,compressed_bytes INTEGER NOT NULL,sha256 TEXT NOT NULL)').run();
  for(let i=0;i<pending.length;i+=40){
   const batch=pending.slice(i,i+40);
   const rows=(await db.prepare('SELECT * FROM v50_review_replay WHERE id IN ('+batch.map(()=>'?').join(',')+')').bind(...batch.map(s=>s.o.key)).all()).results;
   for(const s of batch){
    const row=rows.find(r=>r.id===s.o.key);
    if(!row)continue;
    const v=JSON.parse(await decodeSnapshot(row));
    if(v.reviewId===s.o.reviewId&&v.identity===observationIdentity(s.o)&&v.grade===s.o.grade&&v.weather?.formalTrainingEligible===false){s.research=v.weather;s.stored=true}
    else s.corrupt=true;
   }
  }
  const capacity=(await db.prepare("SELECT id FROM v50_weather WHERE id='current'").all()).meta?.size_after;
  if(!(capacity>0&&capacity<398000000))return {...result,status:'capacity'};
  const need=pending.filter(s=>!s.research&&!s.corrupt&&day(s.o.observedAt)<day(now));
  if(external&&need.length){
   const dates=[...new Set(need.map(s=>day(s.o.observedAt)))].sort();
   const date=dates[Math.floor(now/86400000)%dates.length],group=need.filter(s=>day(s.o.observedAt)===date).slice(0,10);
   const nodes=new Map();
   for(const {o} of group){
    const y=Math.floor(o.lat*4)/4,x=Math.floor(o.lon*4)/4;
    for(const p of [[y,x],[y+.25,x],[y,x+.25],[y+.25,x+.25]])nodes.set(p.join(','),p);
   }
   const r=await grids(db,date,[...nodes.values()],now,fetcher).catch(()=>({status:'unavailable'}));
   result.status=r.status;
   if(r.records)for(const s of group)s.research=historicalWeather(s.o,r.records);
  }
  for(const s of pending){
   if(!s.research||s.corrupt)continue;
   if(!s.stored&&!external)continue;
   if(!s.stored){
    const payload=JSON.stringify({reviewId:s.o.reviewId,identity:observationIdentity(s.o),grade:s.o.grade,weather:s.research,formalTrainingEligible:false,checkedAt:now});
    const c=await encodeSnapshot(payload);
    const row=await db.prepare('INSERT INTO v50_review_replay(id,data,original_bytes,compressed_bytes,sha256) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING *').bind(s.o.key,c.data,c.originalBytes,c.compressedBytes,c.sha256).first();
    if(!row||await decodeSnapshot(row)!==payload)continue;
   }
   result.ids.push(s.o.reviewId);result.research++;
  }
 }catch{result.status='unavailable'}
 return result;
}
