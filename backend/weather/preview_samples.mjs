import {forecastEventHours,selectForecastAt,score,cloudScoreQuality,filterModelRowsAtAge} from './preview_model.mjs';
import {cwaShadow} from './preview_cwa.mjs';
// Events must be supplied by the existing sunrise/sunset calendar.
// Transmission must come from independently validated cloud-ray inputs.
export function previewSamples(cache,events,{now=Date.now(),maxAgeMs=12*3600000,cwaStations=[]}={}){
 if(!Array.isArray(events))throw Error('Invalid event list');
 const fresh=Number.isFinite(cache?.fetchedAt)&&cache.fetchedAt<=now&&now-cache.fetchedAt<=maxAgeMs;
 const records=new Map((cache?.records||[]).map(r=>[JSON.stringify([r.lat,r.lon]),r]));
 return events.map(e=>{
  const base={lat:e.lat,lon:e.lon,time:e.time,score:null,model:null,fallback:null};
  if(!fresh)return {...base,reason:'stale-or-missing-cache'};
  const raw=records.get(JSON.stringify([e.lat,e.lon]));
  const record=raw?{...raw,models:filterModelRowsAtAge(raw.models,now,maxAgeMs)}:null;
  if(!forecastEventHours(e.time))return {...base,reason:'invalid-event-time'};
  const selected=selectForecastAt(record?.models,e.time);
  if(!selected)return {...base,reason:'missing-model-data'};
  const v=selected.values;
  const value=score({low:v.cloud_cover_low,mid:v.cloud_cover_mid,high:v.cloud_cover_high,visibility:v.visibility,rain:v.precipitation,transmission:e.transmission});
  const elevation=Number.isFinite(e.ground)?e.ground:record?.models?.[selected.model]?.elevation;
  const cwa=cwaShadow({score:value,record,event:e,selected,stations:cwaStations,now,ground:elevation});
  return {...base,score:value,cwa,values:v,model:selected.model,fallback:selected.fallback,fusion:selected.fusion,forecastTime:selected.forecastTime,temporalMethod:selected.temporalMethod,forecastTimeEnd:selected.forecastTimeEnd,scoreQuality:cloudScoreQuality(v),fetchedAt:cache.fetchedAt,reason:value===null?'unknown-transmission':null};
 });
}

export {lowCloudResearchSignal} from './preview_model.mjs';
