import {solarPath,screenSolarPath} from './preview_solar_path.mjs';
import {selectBlendedForecast} from './preview_model.mjs';
const rad=Math.PI/180;
export function distanceKm(a,b){
 const x=(b.lat-a.lat)*rad,y=(b.lon-a.lon)*rad;
 return 12742*Math.asin(Math.sqrt(Math.min(1,Math.sin(x/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(y/2)**2)));
}
export function cachedSolarScreen(cache,event,{now=Date.now(),maxAgeMs=12*3600000,maxDistanceKm=35,shared=null}={}){
 const path=solarPath(event.lat,event.lon,event.azimuth);
 const fresh=Number.isFinite(cache?.fetchedAt)&&cache.fetchedAt<=now&&now-cache.fetchedAt<=maxAgeMs;
 const time=Date.parse(event.time+'+08:00');
 const hour=Number.isFinite(time)?new Date(Math.round(time/3600000)*3600000+28800000).toISOString().slice(0,16):null;
 const used=[];
 const result=screenSolarPath(path,p=>{
 if(!hour)return null;
 const nearest=(fresh?cache.records||[]:[]).filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lon)).map(r=>({r,d:distanceKm(p,r)})).filter(x=>x.d<=maxDistanceKm).sort((a,b)=>a.d-b.d);
 for(const x of nearest){const selected=selectBlendedForecast(x.r.models,hour);if(selected){used.push({distanceM:p.distanceM,offsetKm:x.d,model:selected.model,fusion:selected.fusion,source:"v5-independent"});return selected.values;}}
 const fallback=sharedCloudLookup(shared,p,hour,{now,maxAgeMs,maxDistanceKm});
 if(fallback){used.push({distanceM:p.distanceM,offsetKm:fallback.offsetKm,source:fallback.source,fetchedAt:fallback.fetchedAt});return fallback.values;}
 return null;
 },event.elevation,event.observerAltitude??0);
 return {...result,used,coverage:used.length/path.length,independentCoverage:used.filter(x=>x.source==="v5-independent").length/path.length,sharedCoverage:used.filter(x=>x.source==="v4.9.5-shared-readonly").length/path.length,forecastTime:hour};
}

// Read-only V4 cache is a distinct, explicitly labelled fallback, never an ECMWF/GFS record.
export function sharedCloudLookup(shared,pathPoint,hour,{now=Date.now(),maxAgeMs=12*3600000,maxDistanceKm=35}={}){
 if(!Number.isFinite(shared?.fetched)||shared.fetched>now||now-shared.fetched>maxAgeMs||!Array.isArray(shared.points)||!Array.isArray(shared.data)||shared.points.length!==shared.data.length)return null;
 let best=null;
 for(let i=0;i<shared.points.length;i++){
  const p=shared.points[i],r=shared.data[i];if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||![r?.latitude,r?.longitude].every(Number.isFinite)||r.utc_offset_seconds!==28800)continue;
  const loc={lat:r.latitude,lon:r.longitude};if(distanceKm({lat:p[0],lon:p[1]},loc)>35)continue;
  const d=distanceKm(pathPoint,loc);if(d>maxDistanceKm||best&&d>=best.offsetKm)continue;
  const h=r.hourly,k=h?.time?.indexOf(hour)??-1;if(k<0)continue;
  const keys=['cloud_cover_low','cloud_cover_mid','cloud_cover_high'],values=Object.fromEntries(keys.map(key=>[key,h[key]?.[k]]));
  if(!Object.values(values).every(v=>Number.isFinite(v)&&v>=0&&v<=100))continue;
  best={values,offsetKm:d,source:'v4.9.5-shared-readonly',fetchedAt:shared.fetched};
 }
 return best;
}
