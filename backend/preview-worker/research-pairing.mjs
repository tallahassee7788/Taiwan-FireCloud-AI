import {distanceKm} from '../weather/preview_path_lookup.mjs';
import {selectForecast,selectBlendedForecast} from '../weather/preview_model.mjs';
export const RESEARCH_POLICY={version:'v50-research-pairing-1',maxDistanceKm:15,contextDistanceKm:20,maxOffsetMinutes:30,minLeadMinutes:30,formalDistanceKm:5,formalLeadMinutes:60,maxForecastAgeHours:24};
const M=60000,H=60*M;
function validFields(v){return v&&['cloud_cover_low','cloud_cover_mid','cloud_cover_high','relative_humidity_2m'].every(k=>Number.isFinite(v[k])&&v[k]>=0&&v[k]<=100)&&['visibility','precipitation'].every(k=>Number.isFinite(v[k])&&v[k]>=0);}
export function researchMatch(observation,archives,sharedProvenance){
 const o=observation,t=Date.parse(o.observedAt),p=RESEARCH_POLICY;
 if(!Number.isFinite(t)||![o.lat,o.lon].every(Number.isFinite))throw Error('Missing observation metadata');
 const candidates=[];const diagnostic={archives:archives.length,prospective:0,nearbyModelRecords:0,validTimeModelRecords:0};
 for(const a of archives){
  const {availableAt,fetchedAt,records,sha256}=a;
  if(![availableAt,fetchedAt].every(Number.isFinite)||fetchedAt>availableAt||availableAt>t-p.minLeadMinutes*M||fetchedAt<t-p.maxForecastAgeHours*H)continue;
  diagnostic.prospective++;
  for(const r of records){
   const models={},distances={};
   for(const k of ['ecmwf_ifs','gfs_seamless']){
    const v=r.models?.[k];if(!v||![v.latitude,v.longitude].every(Number.isFinite)||v.utc_offset_seconds!==undefined&&v.utc_offset_seconds!==28800)continue;
    const d=distanceKm(o,{lat:v.latitude,lon:v.longitude});if(d>p.maxDistanceKm)continue;
    models[k]=v;distances[k]=d;
   }
   if(!models.ecmwf_ifs)continue;
   diagnostic.nearbyModelRecords++;
   for(const time of models.ecmwf_ifs.hourly?.time??[]){
    const validAt=Date.parse(time+'+08:00'),offsetMinutes=Math.abs(t-validAt)/M,leadMinutes=(validAt-availableAt)/M;
    if(!Number.isFinite(validAt)||offsetMinutes>p.maxOffsetMinutes||leadMinutes<p.minLeadMinutes)continue;
    const chosen=selectBlendedForecast(models,time);if(!chosen||chosen.model!=='ecmwf_ifs'||!validFields(chosen.values))continue;
    const dual=chosen.fusion==='ecmwf80-gfs20',distance=dual?Math.max(distances.ecmwf_ifs,distances.gfs_seamless):distances.ecmwf_ifs;
    diagnostic.validTimeModelRecords++;
    const strict=dual&&distance<=p.formalDistanceKm&&leadMinutes>=p.formalLeadMinutes&&(t-availableAt)/M>=p.formalLeadMinutes;
    candidates.push({track:dual?'B-independent-dual':'B-independent-ecmwf',formalWeatherConditions:strict,rank:distance/p.maxDistanceKm+offsetMinutes/p.maxOffsetMinutes,model:chosen.fusion,values:chosen.values,distancesKm:dual?distances:{ecmwf_ifs:distance},distanceKm:distance,validAt,availableAt,fetchedAt,archiveSha256:sha256,offsetMinutes,leadMinutes,observationLeadMinutes:(t-availableAt)/M,temporalMethod:'nearest-valid-hour',spatialMethod:'nearest-native-grid'});
   }
  }
 }
 candidates.sort((a,b)=>Number(b.formalWeatherConditions)-Number(a.formalWeatherConditions)||Number(b.track==='B-independent-dual')-Number(a.track==='B-independent-dual')||a.rank-b.rank||b.availableAt-a.availableAt);
 const shared=o.historicalContext;const sp=sharedProvenance;
 const sf=sp?.fetchedAt,sa=Date.parse(sp?.publishedAt),sv=Date.parse(shared?.validTime);
 const sharedOK=shared&&Number.isFinite(shared.distanceKm)&&shared.distanceKm>=0&&shared.distanceKm<=p.contextDistanceKm&&Number.isFinite(sf)&&Number.isFinite(sa)&&sf<=sa&&sa<=t-p.minLeadMinutes*M&&sv-sa>=p.minLeadMinutes*M&&Math.abs(t-sv)<=p.maxOffsetMinutes*M&&validFields(shared.fields);
 const sharedCandidate=sharedOK?{track:shared.distanceKm<=p.maxDistanceKm?'B-shared-context':'C-shared-distant-context',formalWeatherConditions:false,distanceKm:shared.distanceKm,offsetMinutes:Math.abs(t-sv)/M,validAt:sv,availableAt:sa,fetchedAt:sf,leadMinutes:(sv-sa)/M,observationLeadMinutes:(t-sa)/M,sourceCommit:sp.sourceCommit,sourcePath:sp.sourcePath,values:shared.fields,spatialMethod:'nearest-native-grid',temporalMethod:'nearest-valid-hour',model:'shared-V4.9.5-unspecified-model'}:null;
 const independent=candidates[0]??null;
 return {id:o.id,period:o.period??null,label:o.label,observedAt:t,policy:p.version,selected:independent??sharedCandidate,independent,shared:sharedCandidate,diagnostic,formalTrainingEligible:false,labelReviewed:o.verified===true,note:'Context candidate only; no verified label, no formal training or accuracy claim'};
}
