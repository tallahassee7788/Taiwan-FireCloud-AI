// Research only. Advect the source cloud layers to the requested event.
// Keep local rain, visibility and 300 km transmission fixed. Never mutate scores.
import {ingestMotionSnapshot,extrapolateCloudMotion} from './preview_satellite_motion.mjs';
import {filterModelRowsAtAge,selectForecastAt,score,preferredModels} from './preview_model.mjs';
import {distanceKm} from './preview_path_lookup.mjs';
export function compareMotion(raw,cache,candidates,now=Date.now()){
 const validHash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
 if(raw?.forecast_eligible!==true||raw.time_quality!=='embedded_confirmed'||!Number.isFinite(Date.parse(raw.available_at))||
    !validHash(raw.current_frame_sha256)||!validHash(raw.previous_frame_sha256)||raw.current_frame_sha256===raw.previous_frame_sha256||
    !Number.isFinite(cache?.fetchedAt)||cache.fetchedAt>now||now-cache.fetchedAt>43200000)return [];
 const {vectors}=ingestMotionSnapshot(raw,{now});
 if(!vectors.length)return [];
 const time=new Date(vectors[0].observedAt+28800000).toISOString().slice(0,16);
 const results=[],sources=new Map();
 for(const p of candidates){
  const target=Date.parse(p.event+'+08:00');
  if(!Number.isFinite(target)||target<now||target-vectors[0].observedAt>7200000||
     p.screenKind!=='300km'||p.independentPathCoverage!==1||!preferredModels.includes(p.model)||
     !Number.isFinite(p.s)||!p.weatherValues)continue;
  let best=null,min=35;
  for(const v of vectors){
   const arrival=extrapolateCloudMotion(v,target,{now});
   if(arrival.status!=='motion-proxy')continue;
   const km=distanceKm(arrival,p);
   if(km<=min){min=km;best=v;}
  }
  if(!best)continue;
  if(!sources.has(best)){
   let value=null,nearest=35;
   for(const r of cache.records){
    const models=filterModelRowsAtAge(r.models,now,43200000);
    const close={};
    for(const k of preferredModels){
     const m=models[k],loc={lat:m?.latitude,lon:m?.longitude};
     if((m?.utc_offset_seconds!==undefined&&m.utc_offset_seconds!==28800)||![r.lat,r.lon,loc.lat,loc.lon].every(Number.isFinite)||distanceKm(r,loc)>35||distanceKm(best,loc)>35)continue;
     close[k]=m;
    }
    const sample=selectForecastAt(close,time);
    if(!sample)continue;
    const m=close[sample.model],d=distanceKm(best,{lat:m.latitude,lon:m.longitude});
    if(d<=nearest){nearest=d;value=sample.values;}
   }
   sources.set(best,value);
  }
  const v=sources.get(best);
  if(!v)continue;
  const alternate=score({low:v.cloud_cover_low,mid:v.cloud_cover_mid,high:v.cloud_cover_high,
    transmission:p.coreTransmission,rain:p.weatherValues.precipitation,visibility:p.weatherValues.visibility});
  if(Number.isFinite(alternate))results.push({lat:p.lat,lon:p.lon,event:p.event,baseline:p.s,alternate,delta:alternate-p.s});
 }
 return results;
}
