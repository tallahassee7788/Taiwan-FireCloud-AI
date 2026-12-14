import {selectForecast,score} from './preview_model.mjs';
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
  const nearest=new Date(Math.round(target/3600000)*3600000+8*3600000).toISOString().slice(0,16);
  const selected=selectForecast(record?.models,nearest);
  if(!selected)return {...base,reason:'missing-model-data'};
  const v=selected.values;
  const value=score({low:v.cloud_cover_low,mid:v.cloud_cover_mid,high:v.cloud_cover_high,visibility:v.visibility,rain:v.precipitation,transmission:e.transmission});
  return {...base,score:value,model:selected.model,fallback:selected.fallback,forecastTime:nearest,fetchedAt:cache.fetchedAt,reason:value===null?'unknown-transmission':null};
 });
}
