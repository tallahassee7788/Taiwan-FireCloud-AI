import {solarPath,screenSolarPath} from './preview_solar_path.mjs';
import {selectBlendedForecast} from './preview_model.mjs';
const rad=Math.PI/180;
export function distanceKm(a,b){
 const x=(b.lat-a.lat)*rad,y=(b.lon-a.lon)*rad;
 return 12742*Math.asin(Math.sqrt(Math.min(1,Math.sin(x/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(y/2)**2)));
}
export function cachedSolarScreen(cache,event,{now=Date.now(),maxAgeMs=12*3600000,maxDistanceKm=35}={}){
 const path=solarPath(event.lat,event.lon,event.azimuth);
 const fresh=Number.isFinite(cache?.fetchedAt)&&cache.fetchedAt<=now&&now-cache.fetchedAt<=maxAgeMs;
 const time=Date.parse(event.time+'+08:00');
 const hour=Number.isFinite(time)?new Date(Math.round(time/3600000)*3600000+28800000).toISOString().slice(0,16):null;
 const used=[];
 const result=screenSolarPath(path,p=>{
 if(!fresh||!hour)return null;
 const nearest=(cache.records||[]).filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lon)).map(r=>({r,d:distanceKm(p,r)})).filter(x=>x.d<=maxDistanceKm).sort((a,b)=>a.d-b.d);
 for(const x of nearest){const selected=selectBlendedForecast(x.r.models,hour);if(selected){used.push({distanceM:p.distanceM,offsetKm:x.d,model:selected.model,fusion:selected.fusion});return selected.values;}}
 return null;
 },event.elevation,event.observerAltitude??0);
 return {...result,used,coverage:used.length/path.length,forecastTime:hour};
}
