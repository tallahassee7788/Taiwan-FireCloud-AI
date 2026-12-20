// Offline V5.1 comparison only. No fetch, persistence or operational score writes.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {solarPositionNow,compactTargets,dailyTargets} from './preview_daily_paths.mjs';
import {solarPath} from './preview_solar_path.mjs';
import {distanceKm} from './preview_path_lookup.mjs';
import {preferredModels,selectForecastAt} from './preview_model.mjs';

const R=6371000, rad=Math.PI/180, ageLimit=12*3600000;
const bands=['cloud_cover_low','cloud_cover_mid','cloud_cover_high'];
const distances=Array.from({length:500},(_,i)=>i+1);

export function decodeTerrain(dem){
 if(dem?.encoding!=='gzip-int16le-base64'||![dem.north,dem.west,dem.step].every(Number.isFinite)||
    dem.step<=0||![dem.width,dem.height].every(n=>Number.isInteger(n)&&n>0)||dem.width*dem.height>1e6)throw Error('DEM metadata');
 const bytes=gunzipSync(Buffer.from(dem.payload,'base64'),{maxOutputLength:2000000});
 if(bytes.length!==2*dem.width*dem.height||createHash('sha256').update(bytes).digest('hex')!==dem.sha256)throw Error('DEM integrity');
 return ({lat,lon})=>{
  const x=Math.round((lon-dem.west)/dem.step),y=Math.round((dem.north-lat)/dem.step);
  if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=dem.width||y>=dem.height)return null;
  const h=bytes.readInt16LE(2*(y*dem.width+x));
  return h< -12000||h>9000?null:Math.max(h,0);
 };
}

// Distances are surface arcs. Heights use the same spherical datum for both ends.
export function beam(d,height,alt,radius=R){
 const a=d/radius,divisor=Math.cos(a)-Math.tan(alt*rad)*Math.sin(a);
 return divisor>0?(radius+height)/divisor-radius:null;
}
export function terrainGate(profile,height,alt){
 if(!Number.isFinite(height)||!Number.isFinite(alt)||!profile.length)return {state:'unknown'};
 const earthShadow=alt<0&&(R+height)*Math.cos(alt*rad)<=R;
 let angle=-90,km=null,missing=0;
 for(const {distanceM,ground} of profile){
  if(!Number.isFinite(ground)){missing++;continue;}
  const d=distanceM/R;
  const limit=Math.atan2((R+ground)*Math.cos(d)-(R+height),(R+ground)*Math.sin(d))/rad;
  if(limit>angle){angle=limit;km=distanceM/1000;}
 }
 return {state:alt<=angle?'blocked':earthShadow?'earth-shadow':missing?'unknown':'clear-at-samples',earthShadow,angle:km===null?null:angle,km,missing};
}

function usable(at,now){return Number.isFinite(at)&&at<=now&&now-at<=ageLimit;}
function grid(cache,time,now){
 const cells=[];
 if(!usable(cache?.fetchedAt,now))return cells;
 for(const r of cache.records??[])for(const model of preferredModels){
  const row=r.models?.[model];
  if(!row||![r.lat,r.lon,row.latitude,row.longitude].every(Number.isFinite)||
     (row.utc_offset_seconds!==undefined&&row.utc_offset_seconds!==28800))continue;
  const at=Object.hasOwn(row,'v50FetchedAt')?row.v50FetchedAt:cache.modelFetchedAt?.[model]??cache.fetchedAt;
  const cell={lat:row.latitude,lon:row.longitude,model,at};
  if(!usable(at,now)||distanceKm(r,cell)>35)continue;
  const sample=selectForecastAt({[model]:row},time);
  if(sample)cells.push({...cell,cloud:bands.map(k=>sample.values[k])});
 }
 return cells;
}

// Interpolate only on a complete rectangle of matching model and acquisition time.
export function cloudAt(point,cells){
 for(const model of preferredModels){
  const near=cells.filter(c=>c.model===model&&distanceKm(point,c)<=35)
   .sort((a,b)=>distanceKm(a,point)-distanceKm(b,point)||b.at-a.at);
  if(!near.length)continue;
  const closest=near[0],same=near.filter(c=>c.at===closest.at);
  const bounds=k=>[Math.max(...same.filter(c=>c[k]<=point[k]).map(c=>c[k])),
                   Math.min(...same.filter(c=>c[k]>=point[k]).map(c=>c[k]))];
  const [w,e]=bounds('lon'),[s,n]=bounds('lat');
  if(w<e&&s<n){
   const corners=[[w,s],[e,s],[w,n],[e,n]].map(([x,y])=>same.find(c=>c.lon===x&&c.lat===y));
   if(corners.every(Boolean)){
    const x=(point.lon-w)/(e-w),y=(point.lat-s)/(n-s);
    const weights=[(1-x)*(1-y),x*(1-y),(1-x)*y,x*y];
    return {model,method:'bilinear',cloud:bands.map((_,i)=>corners.reduce((a,c,j)=>a+c.cloud[i]*weights[j],0))};
   }
  }
  return {model,method:'nearest',cloud:closest.cloud};
 }
 return null;
}

export function screen(samples,height,alt,limit,radius=R){
 let total=0,weighted=0,used=0,missing=0,lastKm=0;
 for(const p of samples){
  const km=p.distanceM/1000;
  if(km>limit)continue;
  const h=beam(p.distanceM,height,alt,radius);
  if(h===null||h<0)return {value:null,reason:'invalid-ray'};
  if(h>16000)continue;
  lastKm=km;
  const cover=p.cell?.cloud[h<3000?0:h<8000?1:2];
  if(!Number.isFinite(cover)||cover<0||cover>100){missing++;continue;}
  const weight=100/(100+km);
  weighted+=weight*(1-cover/100);total+=weight;used++;
 }
 return {value:missing||!used?null:weighted/total,used,missing,lastKm};
}

// Near-field directional sample only. Never substitute a coarse sample for a missing tile.
export function nearHorizon(table,event,az,alt){
 const entry=table?.rows?.[event.lat+','+event.lon];
 const deg=Math.round(az);
 if(!entry||!Number.isFinite(alt)||!(deg>=60&&deg<=120||deg>=240&&deg<=300))return null;
 const [base,data]=entry;
 const bytes=gunzipSync(Buffer.from(data,'base64'),{maxOutputLength:732});
 if(bytes.length!==732||!Number.isFinite(base)||base<0||base>9000)throw Error('near DEM metadata');
 const index=deg<=120?deg-60:deg-240+61;
 const gates=[base+2,3000,8000].map((height,k)=>{
  const raw=bytes.readInt16LE(6*index+2*k);
  if(raw===-32768||height<=base)return {height,state:'unknown'};
  if(Math.abs(raw)>9000)throw Error('near DEM angle');
  const angle=raw/100;
  return {height,angle,state:Math.abs(alt-angle)<=.005?'unknown':alt<angle?'blocked':'clear-at-samples'};
 });
 return {base,az:deg,gates};
}

export function terrainAudit(events,cache,dem,now){
 const ground=decodeTerrain(dem),grids=new Map();
 const table=JSON.parse(readFileSync(new URL('./near_horizon.json',import.meta.url)));
 const gaps250=[];
 const rows=events.map(event=>{
  const sun=solarPositionNow(event.lat,event.lon,new Date(event.time+'+08:00'));
  const base=ground(event);
  const line=solarPath(event.lat,event.lon,sun.az,distances).map(p=>({...p,ground:ground(p)}));
  const eye=terrainGate(line.slice(0,300),base===null?null:base+2,sun.alt);
  if(!grids.has(event.time))grids.set(event.time,grid(cache,event.time,now));
  const cells=grids.get(event.time);
  const samples=line.filter(p=>p.distanceM%50000===0).map(p=>({...p,cell:cloudAt(p,cells)}));
  const quarter=samples.find(p=>p.distanceM===250000);
  if(!quarter.cell)gaps250.push(quarter);
  const layers=[3000,8000].map(height=>{
   if(base===null||height<=base)return {height,state:'unknown'};
   const coreGate=terrainGate(line.slice(0,300),height,sun.alt);
   const extension=screen(samples,height,sun.alt,500);
   const gate=terrainGate(line.slice(0,Math.max(300,extension.lastKm??0)),height,sun.alt);
   const core=screen(samples,height,sun.alt,300);
   return {height,state:coreGate.state,extendedState:gate.state,core,extension,
    effectiveEarthCore:screen(samples,height,sun.alt,300,R*7/6),
    candidate:coreGate.state==='clear-at-samples'?core.value:null};
  });
  const near=nearHorizon(table,event,sun.az,sun.alt);
  if(near){
   const coarse=base===null?null:terrainGate(solarPath(event.lat,event.lon,near.az,distances.slice(0,10)).map(p=>({...p,ground:ground(p)})),base+2,sun.alt);
   near.coarseAngle=coarse&&!coarse.missing?coarse.angle:null;
  }
  return {near,lat:event.lat,lon:event.lon,time:event.time,alt:sun.alt,az:sun.az,base,eye,layers};
 });
 const summary=rows[0]?.layers.map((_,i)=>({
  heightM:rows[0].layers[i].height,
  terrainClear:rows.filter(r=>r.layers[i].state==='clear-at-samples').length,
  ridgeAboveOneCloudClear:rows.filter(r=>r.eye.angle>1&&r.layers[i].state==='clear-at-samples').length,
  comparable300:rows.filter(r=>Number.isFinite(r.layers[i].candidate)).length,
  comparableExtended:rows.filter(r=>r.layers[i].extendedState==='clear-at-samples'&&Number.isFinite(r.layers[i].extension?.value)).length
 }))??[];
 const valid=rows.filter(r=>Number.isFinite(r.near?.gates[0].angle));
 const near10km={source:table.source,available:valid.length,
  missing:rows.length-valid.length,
  paired:valid.filter(r=>Number.isFinite(r.near.coarseAngle)).length,
  eyeDifferenceOver1deg:valid.filter(r=>Number.isFinite(r.near.coarseAngle)&&Math.abs(r.near.gates[0].angle-r.near.coarseAngle)>1).length,
  eyeBlockedHighClear:valid.filter(r=>r.near.gates[0].state==='blocked'&&r.near.gates[2].state==='clear-at-samples').length};
 // Simulate the unused slots only. Planned points never count as real coverage.
 let plan250=null;
 if(events.length===74&&cache?.records?.length>=80&&cache.records.length<=160&&Number.isFinite(now)&&usable(cache.fetchedAt,now)){
  const fixed=cache.records.slice(80);
  const slots=Math.max(0,80-fixed.length);
  const primary=dailyTargets(cache,now,slots).map(([lat,lon])=>({lat,lon}));
  const extra=gaps250.filter(p=>!primary.some(q=>distanceKm(p,q)<=25));
  const targets=compactTargets(extra,slots-primary.length);
  plan250={scenario:'retain-all-supplemental',slots,primary:primary.length,
   missing:gaps250.length,extra:targets.length,providerCalls:0};
 }
 return {plan250,near10km,status:'research-only',source:dem.source,total:rows.length,summary,rows};
}
