import {solarPath,screenSolarPath,effectiveSolarPath} from './preview_solar_path.mjs';
import {forecastEventHours,selectForecastAt,filterModelRowsAtAge,preferredModels} from './preview_model.mjs';
const rad=Math.PI/180;
export function distanceKm(a,b){
 const x=(b.lat-a.lat)*rad,y=(b.lon-a.lon)*rad;
 return 12742*Math.asin(Math.sqrt(Math.min(1,Math.sin(x/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(y/2)**2)));
}
export function cachedSolarScreen(cache,event,{now=Date.now(),maxAgeMs=12*3600000,maxDistanceKm=35,shared=null}={}){
 const path=solarPath(event.lat,event.lon,event.azimuth);
 const fresh=Number.isFinite(cache?.fetchedAt)&&cache.fetchedAt<=now&&now-cache.fetchedAt<=maxAgeMs;
 const hours=forecastEventHours(event.time);
 const hour=hours?.hour??null;
 const used=[];
 const valuesByDistance=new Map();
 // Native-grid validity and row freshness do not change along one ray.
 // Prepare them once instead of repeating the same validation at every sample.
 const records=(fresh?cache.records||[]:[]).flatMap(r=>{
  if(!Number.isFinite(r.lat)||!Number.isFinite(r.lon))return [];
  const rows=Object.entries(filterModelRowsAtAge(r.models,now,maxAgeMs)).flatMap(([key,row])=>{
   if(![row?.latitude,row?.longitude].every(Number.isFinite)||Math.abs(row.latitude)>90||Math.abs(row.longitude)>180||row.utc_offset_seconds!==undefined&&row.utc_offset_seconds!==28800)return [];
   const loc={lat:row.latitude,lon:row.longitude};
   return distanceKm(r,loc)>35?[]:[{key,row,loc}];
  });
  return rows.length?[rows]:[];
 });
 const lookup=p=>{
 if(!hour)return null;
 const candidates=[];
 for(const rows of records){
  // Test each provider native grid separately. Never label distant auxiliary data a local blend.
  const models={},offsets={};
  for(const {key,row,loc} of rows){
   const d=distanceKm(p,loc);
   if(d>maxDistanceKm)continue;
   models[key]=row;offsets[key]=d;
  }
  if(!Object.keys(models).length)continue;
  const selected=selectForecastAt(models,event.time);
  if(!selected)continue;
  const d=selected.fusion==='ecmwf80-gfs20'?Math.max(offsets.ecmwf_ifs,offsets.gfs_seamless):offsets[selected.model];
  candidates.push({selected,d});
 }
 // Primary ECMWF preferred when in range; nearest native-grid distance breaks ties.
 candidates.sort((a,b)=>Number(a.selected.fallback)-Number(b.selected.fallback)||a.d-b.d);
 const x=candidates[0];
 if(x){const selected=x.selected;used.push({distanceM:p.distanceM,offsetKm:x.d,model:selected.model,fusion:selected.fusion,temporalMethod:selected.temporalMethod,forecastTimeEnd:selected.forecastTimeEnd,source:selected.model==="shared_unattributed"?"v4.9.5-shared-readonly":"v5-independent"});return selected.values;}
 const fallback=sharedCloudLookup(shared,p,hour,{now,maxAgeMs,maxDistanceKm,nextHour:hours.nextHour,fraction:hours.fraction});
 if(fallback){used.push({distanceM:p.distanceM,offsetKm:fallback.offsetKm,source:fallback.source,fetchedAt:fallback.fetchedAt,temporalMethod:fallback.temporalMethod,forecastTimeEnd:fallback.forecastTimeEnd});return fallback.values;}
 return null;
 };
 for(const p of path)valuesByDistance.set(p.distanceM,lookup(p));
 const evaluate=limit=>{const segment=path.filter(p=>p.distanceM<=limit*1000);const result=screenSolarPath(segment,p=>valuesByDistance.get(p.distanceM),event.elevation,event.observerAltitude??0);return {...result,coverage:used.filter(u=>u.distanceM<=limit*1000).length/segment.length,independentCoverage:used.filter(u=>u.distanceM<=limit*1000&&u.source==="v5-independent").length/segment.length};};
 const geometry=effectiveSolarPath(path,event.elevation,event.observerAltitude??0);
 const effective=geometry.distanceM===null?{status:'geometry-unknown',transmission:null,independentCoverage:0,distanceM:null}:{...evaluate(geometry.distanceM/1000),distanceM:geometry.distanceM,ceilingM:geometry.ceilingM,geometryStatus:geometry.status};
 // Do not treat shared fallback or incomplete effective coverage as independent.
 effective.independentTransmission=effective.independentCoverage===1&&Number.isFinite(effective.transmission)?effective.transmission:null;
 const result=evaluate(800);
 const tiers={core300:evaluate(300),auxiliary500:evaluate(500),extended800:result};
 const selectedTier=[800,500,300].find(k=>Number.isFinite(tiers[k===800?"extended800":k===500?"auxiliary500":"core300"].transmission))??null;
 const independentTier=[800,500,300].find(k=>{const t=tiers[k===800?"extended800":k===500?"auxiliary500":"core300"];return t.independentCoverage===1&&Number.isFinite(t.transmission);})??null;
 const missing=path.filter(p=>!used.some(u=>u.distanceM===p.distanceM)).map(p=>({lat:p.lat,lon:p.lon,distanceM:p.distanceM,forecastTime:hour}));
 return {...result,tiers,effective,selectedTier,independentTier,used,missing,coverage:used.length/path.length,independentCoverage:used.filter(x=>x.source==="v5-independent").length/path.length,sharedCoverage:used.filter(x=>x.source==="v4.9.5-shared-readonly").length/path.length,forecastTime:hour};
}

// Read-only audit of the same independent-grid radius and event-hour rules.
export function independentPathGaps(cache,event,{now=Date.now(),maxAgeMs=12*3600000,maxDistanceKm=35,pathKm=300}={}){
 if(![300,500,800].includes(pathKm))throw new RangeError("Unsupported independent path distance");
 const cacheFresh=Number.isFinite(cache?.fetchedAt)&&cache.fetchedAt<=now&&now-cache.fetchedAt<=maxAgeMs;
 const forecastTime=forecastEventHours(event.time)?.hour??null;
 const rows=(cache?.records??[]).flatMap(record=>preferredModels.flatMap(model=>{
  const row=record.models?.[model];
  if(![record.lat,record.lon,row?.latitude,row?.longitude].every(Number.isFinite)||Math.abs(row.latitude)>90||Math.abs(row.longitude)>180||row.utc_offset_seconds!==undefined&&row.utc_offset_seconds!==28800)return [];
  const location={lat:row.latitude,lon:row.longitude};
  if(distanceKm(record,location)>35)return [];
  const modelRows={[model]:row};
  const fresh=cacheFresh&&Object.hasOwn(filterModelRowsAtAge(modelRows,now,maxAgeMs),model);
  return [{location,fresh,modelRows,usable:undefined}];
 }));
 return solarPath(event.lat,event.lon,event.azimuth).filter(p=>p.distanceM<=pathKm*1000).flatMap(p=>{
  const nearby=rows.filter(row=>distanceKm(p,row.location)<=maxDistanceKm);
  // Evaluate event-hour interpolation only for native grids that are actually
  // within range, and only once for this event; identical eligibility criteria.
  if(nearby.some(row=>row.fresh&&(row.usable??=Boolean(selectForecastAt(row.modelRows,event.time)))))return [];
  const reason=!forecastTime?'invalid-event-time':!nearby.length?'no-native-grid-in-range':nearby.some(row=>row.fresh)?'missing-event-hour-or-values':'stale-model-cache';
  return [{lat:p.lat,lon:p.lon,distanceM:p.distanceM,forecastTime,reason}];
 });
}

export function coreIndependentGaps(cache,event,options={}){return independentPathGaps(cache,event,{...options,pathKm:300});}

// Read-only V4 cache is a distinct, explicitly labelled fallback, never an ECMWF/GFS record.
export function sharedCloudLookup(shared,pathPoint,hour,{now=Date.now(),maxAgeMs=12*3600000,maxDistanceKm=35,nextHour=null,fraction=0}={}){
 if(!Number.isFinite(shared?.fetched)||shared.fetched>now||now-shared.fetched>maxAgeMs||!Array.isArray(shared.points)||!Array.isArray(shared.data)||shared.points.length!==shared.data.length)return null;
 let best=null;
 for(let i=0;i<shared.points.length;i++){
  const p=shared.points[i],r=shared.data[i];if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||![r?.latitude,r?.longitude].every(Number.isFinite)||r.utc_offset_seconds!==28800)continue;
  const loc={lat:r.latitude,lon:r.longitude};if(distanceKm({lat:p[0],lon:p[1]},loc)>35)continue;
  const d=distanceKm(pathPoint,loc);if(d>maxDistanceKm||best&&d>=best.offsetKm)continue;
  const h=r.hourly,k=h?.time?.indexOf(hour)??-1;if(k<0)continue;
  const keys=['cloud_cover_low','cloud_cover_mid','cloud_cover_high'],values=Object.fromEntries(keys.map(key=>[key,h[key]?.[k]]));
  if(!Object.values(values).every(v=>Number.isFinite(v)&&v>=0&&v<=100))continue;
  const next=fraction>0&&fraction<1?h.time.indexOf(nextHour):-1;
  const end=Object.fromEntries(keys.map(key=>[key,h[key]?.[next]]));
  const interpolated=next>=0&&Object.values(end).every(v=>Number.isFinite(v)&&v>=0&&v<=100);
  best={values:interpolated?Object.fromEntries(keys.map(key=>[key,values[key]+(end[key]-values[key])*fraction])):values,offsetKm:d,source:'v4.9.5-shared-readonly',fetchedAt:shared.fetched,temporalMethod:interpolated?'linear-hourly':fraction===0?'exact-hour':'earlier-hour-only',forecastTimeEnd:interpolated?nextHour:hour};
 }
 return best;
}


