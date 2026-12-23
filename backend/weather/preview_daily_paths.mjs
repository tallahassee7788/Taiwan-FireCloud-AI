// Same point order, UTC+8 event rounding and solar geometry as the V5 map.
// The preview build verifies parity against the generated browser code.
import {distanceKm,coreIndependentGaps} from './preview_path_lookup.mjs';
const points=[];
for(const [lat,west,east] of [[25.1,121.45,121.85],[24.85,121.05,121.85],[24.6,120.85,121.65],[24.35,120.65,121.65],[24.1,120.45,121.65],[23.85,120.35,121.45],[23.6,120.25,121.35],[23.35,120.15,121.35],[23.1,120.15,121.15],[22.85,120.25,121.05],[22.6,120.35,120.85],[22.35,120.55,120.85],[22.05,120.75,120.85]]){for(let lon=west;lon<=east+.001;lon+=.25)points.push([lat,+lon.toFixed(3)]);}
points.push([23.57,119.58],[23.65,119.60],[23.37,119.50],[24.43,118.32],[24.46,118.42],[24.43,118.24],[26.16,119.95],[26.22,120.00],[26.37,120.49],[22.67,121.48],[22.04,121.55],[22.34,120.37],[25.18,122.08],[21.90,120.85],[25.28,121.55]);
points.push([25.3,121.65],[25.15,122.0],[24.95,121.95],[24.65,121.85],[24.35,121.8],[23.85,121.65],[23.45,121.5],[22.95,121.3],[22.15,120.7]);
function solarPositionNow(lat,lon,now=new Date()){
 const local=new Date(now.getTime()+8*3600000),year=local.getUTCFullYear(),n=(Date.UTC(year,local.getUTCMonth(),local.getUTCDate())-Date.UTC(year,0,1))/86400000;
 const g=2*Math.PI*n/((year%4===0&&(year%100!==0||year%400===0))?366:365),eq=229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g)),dec=.006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g);
 const h=((local.getUTCHours()*60+local.getUTCMinutes()+local.getUTCSeconds()/60+eq+4*lon-480)/4-180)*Math.PI/180,p=lat*Math.PI/180;
 return {alt:Math.asin(Math.max(-1,Math.min(1,Math.sin(p)*Math.sin(dec)+Math.cos(p)*Math.cos(dec)*Math.cos(h))))*180/Math.PI,az:(Math.atan2(Math.sin(h),Math.cos(h)*Math.sin(p)-Math.tan(dec)*Math.cos(p))*180/Math.PI+180)%360};
}
function v50LocalSunEvent(lat,lon,day,mode){
  const midnight=Date.parse(day+'T00:00:00+08:00');if(!Number.isFinite(midnight))return null;
  let lo=midnight+(mode==='sunrise'?0:12)*3600000,hi=lo+12*3600000;
  const alt=t=>solarPositionNow(lat,lon,new Date(t)).alt+.833;
  if(mode==='sunrise'?(alt(lo)>=0||alt(hi)<=0):(alt(lo)<=0||alt(hi)>=0))return null;
  while(hi-lo>1000){const m=(lo+hi)/2;if((alt(m)>0)===(mode==='sunrise'))hi=m;else lo=m;}
  return new Date(Math.round((lo+hi)/120000)*60000+28800000).toISOString().slice(0,16);
}
const H=3600000;
function pathsFor(date,mode){
 return points.map(([lat,lon])=>{
  const time=v50LocalSunEvent(lat,lon,date,mode);
  const azimuth=solarPositionNow(lat,lon,new Date(time+'+08:00')).az;
  return {lat,lon,time,azimuth,elevation:0};
 });
}
let cachedAt=null,cachedCohorts=null;
export function dailyPathCohorts(now){
 if(now===cachedAt&&cachedCohorts)return cachedCohorts;
 const localDay=t=>new Date(t+8*H).toISOString().slice(0,10);
 const candidates=[pathsFor(localDay(now-24*H),'sunset'),...[0,1].flatMap(d=>['sunrise','sunset'].map(mode=>pathsFor(localDay(now+d*24*H),mode)))];
 const end=events=>Math.max(...events.map(e=>Date.parse(e.time+'+08:00')));
 const next=candidates.filter(events=>end(events)>=now);
 const recent=candidates.filter(events=>end(events)<now&&now-end(events)<=6*H).at(-1)??[];
 cachedAt=now;cachedCohorts={primary:next[0]??[],following:next[1]??[],recent};return cachedCohorts;
}
export function dailyPaths(now){return dailyPathCohorts(now).primary;}
// Cluster requests only. Real native-grid offsets and usable hours are rechecked after fetch.
export function compactTargets(gaps,limit,radius=25){
 if(limit<=0||!gaps.length)return [];
 const remaining=new Set(gaps),chosen=[];
 const centers=new Map();
 for(const p of gaps){
  for(const d of [-.1,0,.1])for(const e of [-.1,0,.1]){
   const lat=Math.round((p.lat+d)*10)/10,lon=Math.round((p.lon+e)*10)/10;
   centers.set(lat+','+lon,{lat,lon});
  }
 }
 const choices=[...centers.values()].map(c=>{
  const near=[];
  for(const p of gaps){
   if(Math.abs(c.lat-p.lat)>radius/110+.02||Math.abs(c.lon-p.lon)>radius/96+.02)continue;
   const km=distanceKm(c,p);
   if(km<=radius)near.push({p,km});
  }
  return {c,near};
 });
 while(remaining.size&&chosen.length<limit){
  let best=null,count=0,dist=Infinity;
  for(const option of choices){
   let n=0,sum=0;
   for(const {p,km} of option.near)if(remaining.has(p)){n++;sum+=km;}
   if(n>count||n===count&&sum<dist){best=option;count=n;dist=sum;}
  }
  if(!count)break;
  chosen.push([best.c.lat,best.c.lon]);
  for(const {p} of best.near)remaining.delete(p);
 }
 // Never enlarge the actual 35 km native-grid check. Try a slightly
 // wider request cluster only if the first plan exceeds the free slots.
 if(remaining.size&&radius<35)return compactTargets(gaps,limit,radius+2);
 return chosen;
}

export function dailyTargets(snapshot,now,limit,planned=[]){
 const {primary:events,following:second}=dailyPathCohorts(now);
 if(!events.length||limit<=0)return [];
 const plan=(batch,skip,slots)=>compactTargets(batch.flatMap(event=>coreIndependentGaps(snapshot,event,{now})).filter(g=>!skip.some(p=>distanceKm(p,g)<=25)),slots);
 const first=plan(events,planned,limit);
 // Keep the next sunrise/sunset first. Spend only spare slots on the
 // opposite corridor so switching periods need not start from scratch.
 if(first.length>=limit)return first;
 const skip=planned.concat(first.map(([lat,lon])=>({lat,lon})));
 return first.concat(plan(second,skip,limit-first.length));
}

export {solarPositionNow};
