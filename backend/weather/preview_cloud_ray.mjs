import {rayAltitude} from './preview_model.mjs';
// Each sample describes a vertical cloud layer at a known ray distance.
// Cloud fractions are proxies, not measured optical depths.
export function cloudRay(samples,elevationDeg,observerAltitudeM=0){
 if(!Array.isArray(samples)||!samples.length)return {status:'unknown',transmission:null};
 let covered=0,missing=0,transmission=1;
 for(const sample of samples){
  const d=sample?.distanceM;
  const h=rayAltitude(d,elevationDeg,observerAltitudeM);
  if(h===null||!Array.isArray(sample.layers)||!sample.layers.length||sample.layers.some(l=>![l.baseM,l.topM,l.fraction].every(Number.isFinite)||l.baseM<0||l.topM<=l.baseM||l.fraction<0||l.fraction>1)){missing++;continue;}
  covered++;
  const hit=sample.layers.filter(l=>h>=l.baseM&&h<=l.topM);
  if(hit.length)transmission=Math.min(transmission,1-Math.max(...hit.map(l=>l.fraction)));
 }
 return {status:missing?'incomplete':'sampled-proxy',transmission:missing?null:transmission,covered,missing};
}
