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
