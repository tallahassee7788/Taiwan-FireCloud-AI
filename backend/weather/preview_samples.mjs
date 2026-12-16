import {selectBlendedForecast,score} from './preview_model.mjs';
// Events must be supplied by the existing sunrise/sunset calendar.
// Transmission must come from independently validated cloud-ray inputs.
export function previewSamples(cache,events,{now=Date.now(),maxAgeMs=12*3600000}={}){
 if(!Array.isArray(events))throw Error('Invalid event list');
 const fresh=Number.isFinite(cache?.fetchedAt)&&cache.fetchedAt<=now&&now-cache.fetchedAt<=maxAgeMs;
 const records=new Map((cache?.records||[]).map(r=>[JSON.stringify([r.lat,r.lon]),r]));
 return events.map(e=>{
  const base={lat:e.lat,lon:e.lon,time:e.time,score:null,model:null,fallback:null};
  if(!fresh)return {...base,reason:'stale-or-missing-cache'};
  const record=records.get(JSON.stringify([e.lat,e.lon]));
  const target=Date.parse(e.time+'+08:00');
  if(!Number.isFinite(target))return {...base,reason:'invalid-event-time'};
  // Never round a twilight event forward to a later hour.
  const lower=Math.floor(target/3600000)*3600000;
  const localHour=t=>new Date(t+8*3600000).toISOString().slice(0,16);
  const nearest=localHour(lower);
  const fraction=(target-lower)/3600000;
  const selected=selectBlendedForecast(record?.models,nearest);
  const next=selectBlendedForecast(record?.models,localHour(lower+3600000));
  if(!selected)return {...base,reason:'missing-model-data'};
  // Interpolate only within the same model; otherwise retain the earlier sample
  // and expose reduced temporal fidelity. No extra provider requests.
  const interpolated=fraction>0&&next?.model===selected.model&&next?.fusion===selected.fusion;
  const v=interpolated?Object.fromEntries(Object.entries(selected.values).map(([k,x])=>[k,x+(next.values[k]-x)*fraction])):selected.values;
  const value=score({low:v.cloud_cover_low,mid:v.cloud_cover_mid,high:v.cloud_cover_high,visibility:v.visibility,rain:v.precipitation,transmission:e.transmission});
  return {...base,score:value,values:v,model:selected.model,fallback:selected.fallback,fusion:selected.fusion,forecastTime:nearest,temporalMethod:interpolated?'linear-hourly':fraction===0?'exact-hour':'earlier-hour-only',forecastTimeEnd:interpolated?localHour(lower+3600000):nearest,fetchedAt:cache.fetchedAt,reason:value===null?'unknown-transmission':null};
 });
}
