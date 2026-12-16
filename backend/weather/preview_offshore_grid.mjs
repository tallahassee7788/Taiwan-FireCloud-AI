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
