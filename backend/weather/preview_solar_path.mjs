import {rayAltitude} from './preview_model.mjs';
import {cloudRay} from './preview_cloud_ray.mjs';
const R=6371000,rad=Math.PI/180;
export function solarPath(lat,lon,azimuth,distances=[25,50,100,150,200,300,400,500,600,700,800]){
 if(![lat,lon,azimuth].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lon)>180||!Array.isArray(distances)||distances.some(d=>!Number.isFinite(d)||d<=0||d>800))throw Error('Invalid solar path');
 const a=lat*rad,b=lon*rad,z=azimuth*rad;
 return distances.map(km=>{const d=km*1000/R,p=Math.asin(Math.sin(a)*Math.cos(d)+Math.cos(a)*Math.sin(d)*Math.cos(z)),q=b+Math.atan2(Math.sin(z)*Math.sin(d)*Math.cos(a),Math.cos(d)-Math.sin(a)*Math.sin(p));return {lat:p/rad,lon:((q/rad+540)%360)-180,distanceM:km*1000};});
}
export function cloudHeightProxy(values){
 const bands=[['cloud_cover_low',0,2000],['cloud_cover_mid',2000,6000],['cloud_cover_high',6000,13000]];
 if(!bands.every(([k])=>Number.isFinite(values?.[k])&&values[k]>=0&&values[k]<=100))return null;
 return bands.map(([k,baseM,topM])=>({baseM,topM,fraction:values[k]/100}));
}
export function screenSolarPath(path,lookup,elevation,observerAltitude=0){
 const samples=path.map(p=>({...p,layers:cloudHeightProxy(lookup(p))}));
 const full=cloudRay(samples,elevation,observerAltitude);
 // Secondary geometry-only proxy: missing samples above the model's fixed 13 km
 // cloud ceiling cannot screen this proxy ray. This is NOT complete 800 km coverage.
 const heights=samples.map(p=>rayAltitude(p.distanceM,elevation,observerAltitude));
 const relevant=samples.filter((p,i)=>heights[i]!==null&&heights[i]<=13000);
 const valid=heights.every(h=>h!==null&&h>=0)&&relevant.length>0;
 const proxy=valid?cloudRay(relevant,elevation,observerAltitude):null;
 return {...full,relevantProxy:{status:!valid?'geometry-unknown':proxy.transmission===null?'incomplete-model-layer-path':'experimental-fixed-layer-proxy',transmission:proxy?.transmission??null,relevant:relevant.length,covered:proxy?.covered??0,ceilingM:13000},heightSource:'fixed-altitude-proxy-not-observed-cloud-base',requested:samples.length};
}

 // Conservative sampled geometry: retain every sample up to the last potentially
 // cloud-intersecting position. Negative twilight angles may extend the path.
 // Fixed cloud ceiling is a research assumption, not observed cloud height.
export function effectiveSolarPath(path,elevation,observerAltitude=0,ceilingM=16000){
 if(!Array.isArray(path)||!path.length||!Number.isFinite(ceilingM)||ceilingM<13000||ceilingM>20000)return {status:'unknown',samples:[],distanceM:null};
 const heights=path.map(p=>rayAltitude(p.distanceM,elevation,observerAltitude));
 if(heights.some(h=>h===null||h<0))return {status:'unknown',samples:[],distanceM:null};
 let last=-1;
 for(let i=0;i<path.length;i++)if(heights[i]<=ceilingM)last=i;
 // Keep one boundary sample to avoid treating a coarse sample as an exact crossing.
 const end=Math.min(path.length-1,Math.max(0,last+1));
 return {status:'experimental-effective-geometry',samples:path.slice(0,end+1),distanceM:path[end].distanceM,ceilingM};
}
