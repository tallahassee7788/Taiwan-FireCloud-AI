// V5 preview only: CWA server cache and conservative shadow humidity correction.
import {selectForecastAt} from './preview_model.mjs';
export const CWA_DATASETS={'O-A0001-001':60*60000,'O-A0003-001':10*60000};
export const CWA_MAX_AGE=180*60000;
const numeric=x=>typeof x==='number'||typeof x==='string'&&x.trim()!==''?Number(x):NaN;
const stamp=x=>typeof x==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(x)?Date.parse(x):NaN;
const validStation=(s,now)=>typeof s?.id==='string'&&/^[A-Z0-9_-]{1,24}$/i.test(s.id)&&Object.hasOwn(CWA_DATASETS,s.dataset_id)&&Number.isFinite(s.lat)&&s.lat>=20&&s.lat<=28&&Number.isFinite(s.lon)&&s.lon>=116&&s.lon<=124&&Number.isFinite(s.humidity_pct)&&s.humidity_pct>=0&&s.humidity_pct<=100&&Number.isFinite(stamp(s.observed_at))&&stamp(s.observed_at)<=now&&now-stamp(s.observed_at)<=CWA_MAX_AGE;
export function normalizeCwa(raw,id,now=Date.now()){
 if(!Object.hasOwn(CWA_DATASETS,id)||!Array.isArray(raw?.records?.Station)||raw.records.Station.length>3000)throw Error('invalid CWA station envelope');
 const stations=[];
 for(const s of raw.records.Station){
  const geo=s.GeoInfo,coord=geo?.Coordinates?.find(c=>/WGS\s*84/i.test(c?.CoordinateName||''));
  const dt=stamp(s.ObsTime?.DateTime),idValue=String(s.StationId??s.StationID??'').trim(),e=s.WeatherElement;
  const row={id:idValue,dataset_id:id,delivery_source:'rest',lat:numeric(coord?.StationLatitude),lon:numeric(coord?.StationLongitude),observed_at:Number.isFinite(dt)?new Date(dt).toISOString():null,humidity_pct:numeric(e?.RelativeHumidity),elevation_m:numeric(geo?.StationAltitude)};
  if(!validStation(row,now))continue;
  if(!Number.isFinite(row.elevation_m)||row.elevation_m< -100||row.elevation_m>5000)row.elevation_m=null;
  stations.push(row);
 }
 return mergeCwa(stations,now);
}
export function mergeCwa(stations,now=Date.now()){
 const byId=new Map();
 for(const s of stations??[]){
  if(!validStation(s,now))continue;
  const key=s.id.toUpperCase(),prior=byId.get(key),t=stamp(s.observed_at),p=stamp(prior?.observed_at);
  if(!prior||t>p||t===p&&s.dataset_id==='O-A0003-001'&&prior.dataset_id!=='O-A0003-001')byId.set(key,{...s,id:key});
 }
 return [...byId.values()].sort((a,b)=>a.id.localeCompare(b.id));
}
export function cwaDue(scheduledAt){
 if(!Number.isFinite(scheduledAt))return [];
 const min=new Date(scheduledAt).getUTCMinutes();
 if(min%10!==0)return [];
 return min===10?['O-A0001-001','O-A0003-001']:['O-A0003-001'];
}
const retryDelay=(r,now)=>{
 const raw=r.headers?.get?.('Retry-After'),delay=raw&&/^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:NaN;
 return Number.isFinite(delay)&&delay>0?Math.max(60000,delay):86400000;
};
export async function refreshCwaDataset(env,id,scheduledAt,{now=Date.now(),fetcher=fetch}={}){
 if(env.V50_CWA_ENABLED!=='true'||!env.CWA_API_KEY)return {status:'disabled-or-missing-key'};
 const interval=CWA_DATASETS[id];
 if(!interval||!cwaDue(scheduledAt).includes(id)||scheduledAt>now||now-scheduledAt>=600000)return {status:'not-due'};
 const db=env.V50_CACHE,slot=Math.floor(scheduledAt/interval);
 // Claim exactly one request per slot, even after failure/restart; the previous good payload is never replaced by a failure.
 const claim=await db.prepare("INSERT INTO v50_cwa_cache(dataset_id,last_slot,last_attempt_at,status) VALUES(?,?,?,'fetching') ON CONFLICT(dataset_id) DO UPDATE SET last_slot=excluded.last_slot,last_attempt_at=excluded.last_attempt_at,status='fetching' WHERE v50_cwa_cache.last_slot<excluded.last_slot AND v50_cwa_cache.cooldown_until<=?").bind(id,slot,now,now).run();
 if(claim.meta.changes!==1)return {status:'duplicate-or-cooldown'};
 let status='error',cooldown=0,stations=null;
 try{
  const q=new URLSearchParams({Authorization:env.CWA_API_KEY,format:'JSON'});
  const r=await fetcher('https://opendata.cwa.gov.tw/api/v1/rest/datastore/'+id+'?'+q,{signal:AbortSignal.timeout(20000)});
  if(r.status===429){status='rate-limited';cooldown=now+retryDelay(r,now);}
  else if(!r.ok)status='http-'+r.status;
  else{
   const raw=await r.text();if(raw.length>12000000)throw Error('bounded response exceeded');
   const valid=normalizeCwa(JSON.parse(raw),id,now);
   if(valid.length){stations=valid;status='stored';}
   else status='no-fresh-valid-stations';
  }
 }catch{status='transport-or-invalid';}
 const write=stations?await db.prepare("UPDATE v50_cwa_cache SET payload=?,fetched_at=?,status=?,cooldown_until=? WHERE dataset_id=? AND last_slot=?").bind(JSON.stringify(stations),now,status,cooldown,id,slot).run():await db.prepare("UPDATE v50_cwa_cache SET status=?,cooldown_until=? WHERE dataset_id=? AND last_slot=?").bind(status,cooldown,id,slot).run();
 if(write.meta.changes!==1)return {status:'claim-lost'};
 return {status,count:stations?.length??0,cooldownUntil:cooldown};
}
export async function readCwaCache(db,now=Date.now()){
 const rows=(await db.prepare("SELECT dataset_id,last_attempt_at,status,fetched_at,payload,cooldown_until FROM v50_cwa_cache").all()).results;
 const collected=[],datasets={};
 for(const id of Object.keys(CWA_DATASETS)){
  const row=rows.find(r=>r.dataset_id===id);let valid=[];
  try{valid=mergeCwa(JSON.parse(row?.payload||'[]').filter(s=>s.dataset_id===id),now);}catch{}
  collected.push(...valid);
  const newest=valid.length?Math.max(...valid.map(s=>stamp(s.observed_at))):null;
  datasets[id]={status:row?.status??'not-run',freshStations:valid.length,newestObservedAt:newest,lastAttemptAt:row?.last_attempt_at??null,fetchedAt:row?.fetched_at??null,cooldownUntil:row?.cooldown_until??0};
 }
 const stations=mergeCwa(collected,now);
 return {status:stations.length?'available':'unavailable',generatedAt:now,freshnessLimitMinutes:180,datasets,stations};
}
// Retain existing V4 spatial/time/weight bounds, but only where ground elevation and
// a contemporaneous same-model humidity estimate exist. A/B is shadow evidence, not promotion.
export function cwaShadow({score,record,event,selected,stations,now=Date.now(),ground}){
 const untouched={scoreA:score,scoreB:score,count:0,weight:0,bias:null,status:'no-supported-cwa'};
 const target=stamp(event.time+'+08:00'),lead=(target-now)/3600000;
 if(!Number.isFinite(score)||!Number.isFinite(lead)||lead<0||lead>=3||!Number.isFinite(ground)||!selected||selected.fusion==='shared-unattributed')return untouched;
 const current=selectForecastAt(record?.models,new Date(now+28800000).toISOString().slice(0,16));
 const rh=current?.values?.relative_humidity_2m,prior=selected.values?.relative_humidity_2m;
 if(current?.fusion!==selected.fusion||!Number.isFinite(rh)||!Number.isFinite(prior))return untouched;
 const near=mergeCwa(stations,now).flatMap(s=>{
  if(!Number.isFinite(s.elevation_m))return [];
  const km=111.2*Math.hypot(s.lat-event.lat,(s.lon-event.lon)*Math.cos(event.lat*Math.PI/180)),age=(now-stamp(s.observed_at))/3600000;
  const w=km<15?(1-km/15)*(1-age/3)/(1+Math.pow((ground-s.elevation_m)/300,2)):0;
  return w>0?[{km,w,rh:s.humidity_pct,id:s.id,observedAt:s.observed_at}]:[];
 }).sort((a,b)=>b.w-a.w||a.km-b.km).slice(0,3);
 if(!near.length)return untouched;
 const sum=near.reduce((a,s)=>a+s.w,0),mean=near.reduce((a,s)=>a+s.w*s.rh,0)/sum;
 const weight=.2*(1-lead/3)*near[0].w,bias=Math.max(-20,Math.min(20,mean-rh)),after=Math.max(0,Math.min(100,prior+weight*bias));
 // Ratio of the existing legacy humidity factors; no CWA means exactly score A.
 const factor=h=>.8+.2*(1-h/100),scoreB=Math.max(0,Math.min(100,Math.round(score*factor(after)/factor(prior))));
 return {scoreA:score,scoreB,count:near.length,weight,bias,humidityBefore:prior,humidityAfter:after,stations:near.map(s=>({id:s.id,observedAt:s.observedAt})),status:'experimental-shadow'};
}
