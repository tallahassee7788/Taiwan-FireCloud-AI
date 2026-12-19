import {solarPath} from './preview_solar_path.mjs';
import {distanceKm} from './preview_path_lookup.mjs';
export function offshoreGrid(points,{limit=24,spacingKm=65}={}){
 if(!Array.isArray(points)||!points.length||!Number.isInteger(limit)||limit<0||limit>24||!Number.isFinite(spacingKm)||spacingKm<35)throw Error('Invalid grid budget');
 const existing=points.map(([lat,lon])=>({lat,lon}));
 const anchors=[[25.1,121.5],[23.7,120.8],[22.1,120.8],[23.6,119.6]];
 const candidates=anchors.flatMap(([lat,lon])=>[65,90,115,245,270,295].flatMap(az=>solarPath(lat,lon,az,[50,100,200,400,600,800])));
 const selected=[];
 while(selected.length<limit){
 let best=null,bestDistance=spacingKm;
 for(const p of candidates){
 const d=Math.min(...existing.concat(selected).map(q=>distanceKm(p,q)));
 if(d>bestDistance){best=p;bestDistance=d;}
 }
 if(!best)break;
 selected.push({lat:+best.lat.toFixed(3),lon:+best.lon.toFixed(3)});
 }
 return selected.map(p=>[p.lat,p.lon]);
}

// Prioritize actual 800 km path coverage, not distance from existing points.
// Retains every local grid point and the existing 80-point total request cap.
export function coverageGrid(points,{limit=Math.min(24,Math.max(0,80-points.length)),radiusKm=35}={}){
 if(!Array.isArray(points)||!points.length||!Number.isInteger(limit)||limit<0||limit>24||points.length+limit>80||radiusKm!==35)throw Error('Invalid coverage budget');
 const existing=points.map(([lat,lon])=>({lat,lon}));
 const paths=existing.flatMap(({lat,lon})=>[65,90,110,115,245,250,270,295].flatMap(az=>solarPath(lat,lon,az)));
 let uncovered=paths.filter(p=>!existing.some(q=>distanceKm(p,q)<=radiusKm));
 const candidates=[...new Map(uncovered.filter(p=>p.lat>=15&&p.lat<=32&&p.lon>=110&&p.lon<=135).map(p=>{const q={lat:+p.lat.toFixed(3),lon:+p.lon.toFixed(3)};return [q.lat+','+q.lon,q];})).values()];
 const choices=[];
 // Bounds: at most 80*8*11 candidate positions, 24 additions.
 // Precompute coverage on demand; choose maximum missing path samples first.
 const coverage=candidates.map(q=>uncovered.map((p,i)=>distanceKm(p,q)<=radiusKm?i:-1).filter(i=>i>=0));
 const pending=new Set(uncovered.map((_,i)=>i));
 const groups=[[0,200000],[200000,500000],[500000,800001]];
 for(let k=0;k<limit&&pending.size;k++){
  let best=-1,gain=0;
  for(let i=0;i<candidates.length;i++){const [lo,hi]=groups[k%groups.length];const n=coverage[i].reduce((sum,j)=>sum+Number(pending.has(j))*(uncovered[j].distanceM>=lo&&uncovered[j].distanceM<hi?4:1),0);if(n>gain){gain=n;best=i;}}
  if(best<0)break;
  choices.push([candidates[best].lat,candidates[best].lon]);for(const j of coverage[best])pending.delete(j);
 }
 return choices;
}

// Plan the next three days' real seasonal sunrise/sunset directions rather than
// spreading the six available offshore slots over every season at once.
export function seasonalPaths(points,date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z')))throw Error('Invalid seasonal date');
 const day=Date.parse(date+'T00:00:00Z'),rad=Math.PI/180;
 return points.flatMap(([lat,lon])=>[0,1,2].flatMap(offset=>{
  const t=new Date(day+offset*86400000),n=(t-Date.UTC(t.getUTCFullYear(),0,0))/86400000;
  const dec=23.44*Math.sin(2*Math.PI*(n-81)/365)*rad;
  const a=Math.acos(Math.max(-1,Math.min(1,Math.sin(dec)/Math.cos(lat*rad))))/rad;
  return [a,360-a].map(az=>solarPath(lat,lon,az));
 }));
}
const asLocation=([lat,lon])=>({lat,lon});
const covered=(p,locations)=>locations.some(q=>distanceKm(p,q)<=35);

// One request can cover only one witness: a native grid cell is at most 35 km
// from its request, and a path sample at most another 35 km from that cell.
export function coreRequestLowerBound(localPoints,paths){
 const local=localPoints.map(asLocation);
 const reachKm=70;
 const missing=paths.flat().filter(p=>p.distanceM<=300000&&local.every(q=>distanceKm(p,q)>reachKm));
 const witnesses=[];
 for(const p of missing)if(witnesses.every(q=>distanceKm(p,q)>2*reachKm))witnesses.push(p);
 return {minimumAdditionalCoordinates:witnesses.length,missingSamplesBeyondLocalReach:missing.length,witnesses};
}
export function coveragePlanMetrics(points,extras,sharedPoints,date){
 const paths=seasonalPaths(points,date), own=points.concat(extras).map(asLocation),shared=sharedPoints.map(asLocation);
 const total=paths.reduce((n,path)=>n+path.length,0);
 const ownCounts=paths.map(path=>path.filter(p=>covered(p,own)).length);
 const combined=paths.map(path=>path.filter(p=>covered(p,own)||covered(p,shared)).length);
 const tiers=Object.fromEntries([300,500,800].map(k=>{
  const segments=paths.map(path=>path.filter(p=>p.distanceM<=k*1000));
  const counts=segments.map(path=>path.filter(p=>covered(p,own)).length);
  return [k,{total:segments.reduce((n,p)=>n+p.length,0),independentSamples:counts.reduce((a,b)=>a+b,0),completeIndependentPaths:counts.filter((n,i)=>n===segments[i].length).length}];
 }));
 return {paths:paths.length,total,independentSamples:ownCounts.reduce((a,b)=>a+b,0),combinedSamples:combined.reduce((a,b)=>a+b,0),completeCombinedPaths:combined.filter(n=>n===11).length,tiers};
}
export function seasonalCoverageGrid(points,{date,sharedPoints=[],limit=Math.min(24,Math.max(0,80-points.length))}={}){
 if(!Array.isArray(points)||!points.length||!Array.isArray(sharedPoints)||!Number.isInteger(limit)||limit<0||limit>24||points.length+limit>80||sharedPoints.length>1000||points.concat(sharedPoints).some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw Error('Invalid seasonal coverage budget');
 const own=points.map(asLocation),shared=sharedPoints.map(asLocation);
 const flat=seasonalPaths(points,date).flat();
 const pending=flat.map(p=>!covered(p,own));
 const combined=flat.map((p,i)=>pending[i]&&!covered(p,shared));
 const candidates=[...new Map(flat.filter((p,i)=>pending[i]&&p.lat>=15&&p.lat<=32&&p.lon>=110&&p.lon<=135).map(p=>{const q={lat:+p.lat.toFixed(3),lon:+p.lon.toFixed(3)};return [q.lat+','+q.lon,q];})).values()];
 const hits=candidates.map(q=>flat.map((p,i)=>pending[i]&&distanceKm(p,q)<=35?i:-1).filter(i=>i>=0));
 const originalPending=pending.slice(),originalCombined=combined.slice();
 const plan=core=>{
 for(let i=0;i<pending.length;i++){pending[i]=originalPending[i];combined[i]=originalCombined[i];}
 const output=[];
 for(let j=0;j<limit;j++){
  let best=-1,bestScore=0;
  for(let i=0;i<candidates.length;i++){
   // Fill gaps in both independent and combined paths; never count shared
   // geometry as independent model data. Weighted toward otherwise uncovered gaps.
   const gain=hits[i].reduce((s,k)=>{const d=flat[k].distanceM;const priority=d<=300000?8:d<=500000?3:1;return s+(pending[k]?(core?priority:1):0)+(combined[k]?(core?priority:8):0);},0);
   if(gain>bestScore){bestScore=gain;best=i;}
  }
  if(best<0)break;
  output.push([candidates[best].lat,candidates[best].lon]);
  for(const k of hits[best]){pending[k]=false;combined[k]=false;}
 }
 return output;
 };
 const baseline=plan(false),candidate=plan(true);
 const b=coveragePlanMetrics(points,baseline,sharedPoints,date),c=coveragePlanMetrics(points,candidate,sharedPoints,date);
 return c.combinedSamples>=b.combinedSamples&&c.completeCombinedPaths>=b.completeCombinedPaths&&c.tiers[300].independentSamples>=b.tiers[300].independentSamples&&c.tiers[300].completeIndependentPaths>=b.tiers[300].completeIndependentPaths?candidate:baseline;
}

// The preview grid is ordered as 74 local sites followed by six offshore samples.
// Produce a candidate for comparison without moving the deployed coordinates.
export function proposeOffshoreGrid(points,now){
 if(points.length!==80)return points;
 const local=points.slice(0,74),current=points.slice(74);
 const date=new Date(now+28800000).toISOString().slice(0,10);
 const proposal=seasonalCoverageGrid(local,{date});
 if(proposal.length!==current.length)return points;
 const before=coveragePlanMetrics(local,current,[],date).tiers[300];
 const after=coveragePlanMetrics(local,proposal,[],date).tiers[300];
 if(after.completeIndependentPaths<before.completeIndependentPaths||after.independentSamples<before.independentSamples)return points;
 if(after.completeIndependentPaths===before.completeIndependentPaths&&after.independentSamples===before.independentSamples)return points;
 return local.concat(proposal);
}
