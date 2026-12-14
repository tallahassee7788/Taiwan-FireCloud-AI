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
 return {...cloudRay(samples,elevation,observerAltitude),heightSource:'fixed-altitude-proxy-not-observed-cloud-base',requested:samples.length};
}
