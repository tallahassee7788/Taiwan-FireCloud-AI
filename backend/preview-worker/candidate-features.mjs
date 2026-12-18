// Candidate-only context matching, using archived V5 weather. Never manufactures reviewed labels.
import {decodeSnapshot} from './compression.mjs';
import {eligibleWeatherLocation,matchWeatherStates,observationIdentity,saveFeatureRows,readFeatureRows} from './forecast-evidence.mjs';
import {fields} from '../weather/preview_model.mjs';
const DAY=86400000,H=3600000;
const parse=s=>{try{return JSON.parse(s)}catch{return null}};
export function candidateObservation(r,now){
 const p=parse(r.payload);
 if(!p||p.id!==r.id||p.verified!==false||p.trainingEligible!==false||r.training_eligible!==0||!['positive','point-negative','fog-obscured'].includes(p.label)||p.lat!==r.latitude||p.lon!==r.longitude||Date.parse(p.observedAt)!==r.observed_at)return null;
 const o={id:r.id,lat:r.latitude,lon:r.longitude,observedAt:r.observed_at,period:p.period,label:p.label};
 return eligibleWeatherLocation(o,now)?o:null;
}
export function validCandidateWeather(weather,o){
 const w=weather;
 if(!w||!o||w.fusion!=='ecmwf80-gfs20'||w.period!==o.period||w.observedAt!==o.observedAt||!/^([0-9a-f]{64})$/.test(w.archiveSha256??'')||![w.fetchedAt,w.availableAt,w.validAt,w.distanceKm,w.maxDistanceKm].every(Number.isFinite)||!(w.fetchedAt<=w.availableAt&&w.availableAt<=o.observedAt-H&&w.fetchedAt>=o.observedAt-DAY&&w.validAt-w.availableAt>=H&&Math.abs(w.validAt-o.observedAt)<=H/2)||!(0<=w.distanceKm&&w.distanceKm<=w.maxDistanceKm&&w.maxDistanceKm<50)||!Number.isInteger(w.gridCount)||w.gridCount<1||w.gridCount>4||(w.maxDistanceKm>15&&w.gridCount<2)||w.spatialWeight!==(w.maxDistanceKm<=5?1:w.maxDistanceKm<=15?.9:w.maxDistanceKm<=25?.7:w.maxDistanceKm<=35?.4:.2))return false;
 return !Object.hasOwn(w,'grade')&&fields.every(k=>Number.isFinite(w.fields?.[k])&&w.fields[k]>=0)&&['cloud_cover_low','cloud_cover_mid','cloud_cover_high','relative_humidity_2m'].every(k=>w.fields[k]<=100);
}
export async function decodeCandidateFeature(r,o){
 if(!r||!o)return null;
 const p=JSON.parse(await decodeSnapshot(r));
 if(p.identity!==observationIdentity(o)||p.id!==o.id||p.weather?.archiveSha256!==r.archive_sha256||p.formalTrainingEligible!==false||!validCandidateWeather(p.weather,o))throw Error('Candidate feature integrity or provenance mismatch');
 return p.weather;
}
export async function syncCandidateFeatures(db,now=Date.now()){
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='v50_observation_candidates'").first();
 if(!exists)return {status:'blocked-no-candidate-table',providerCalls:0};
 // Only observations with possible retained pre-event data. No external acquisition.
 const rows=(await db.prepare("SELECT o.id,o.observed_at,o.latitude,o.longitude,o.payload,o.training_eligible FROM v50_observation_candidates o WHERE o.observed_at>=? AND o.observed_at<=? AND NOT EXISTS(SELECT 1 FROM v50_candidate_weather_features f WHERE f.id=o.id) ORDER BY o.observed_at DESC LIMIT 101").bind(now-21*DAY,now).all()).results;
 if(rows.length>100)return {status:'blocked-candidate-batch-bound',providerCalls:0};
 const unique=new Map();let invalid=0,duplicate=0;
 for(const r of rows){const o=candidateObservation(r,now);if(!o){invalid++;continue}const k=observationIdentity(o);if(unique.has(k)){duplicate++;continue}unique.set(k,o);}
 const {states,archiveCount}=await matchWeatherStates(db,[...unique.values()],now);
 const matched=states.filter(s=>s.best&&validCandidateWeather(s.best,s.o));let persisted=0,capacityBlocked=0;
 if(matched.length){
  const c=await db.prepare("SELECT id FROM v50_weather WHERE id='current'").all();
  if(!Number.isSafeInteger(c.meta?.size_after)||c.meta.size_after<=0||c.meta.size_after>=398000000)capacityBlocked=matched.length;
  else{
   const stored=await saveFeatureRows(db,'v50_candidate_weather_features',matched.map(s=>({id:s.o.id,payload:{id:s.o.id,identity:observationIdentity(s.o),weather:s.best,formalTrainingEligible:false}})),now);
   for(const s of matched){if(!(await decodeCandidateFeature(stored.get(s.o.id),s.o)))throw Error('Candidate feature write unverified');persisted++;}
  }
 }
 return {status:persisted?'verified-archived-candidate-features':capacityBlocked?'blocked-capacity':'blocked-no-new-compatible-archive',checked:rows.length,invalid,duplicate,archiveCount,noProspectiveArchive:states.filter(s=>!s.prior).length,noCompatibleGridHourOrBlend:states.filter(s=>s.prior&&!s.best).length,matched:matched.length,persisted,capacityBlocked,fogContext:matched.filter(s=>s.o.label==='fog-obscured').length,formalTrainingEligible:0,providerCalls:0};
}
