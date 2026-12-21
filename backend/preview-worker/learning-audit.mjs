import {decodeSnapshot} from './compression.mjs';
// The three evidence tracks are not interchangeable; never count a photo twice.
import {fields} from '../weather/preview_model.mjs';
import {candidateObservation,decodeCandidateFeature,syncCandidateFeatures} from './candidate-features.mjs';
const dayOf=t=>new Date(t+28800000).toISOString().slice(0,10);
const parse=s=>{try{return JSON.parse(s)}catch{return null}};
const validFields=v=>v&&fields.every(k=>Number.isFinite(v[k])&&v[k]>=0)&&['cloud_cover_low','cloud_cover_mid','cloud_cover_high','relative_humidity_2m'].every(k=>v[k]<=100);
const labels=new Set(['positive','point-negative']);
const identity=(r,o)=>JSON.stringify([r.observed_at,r.latitude,r.longitude,o.period]);
export function validHistorical(p,o){
 if(!p||p.id!==o.id||p.status!=='historical-research-paired'||p.source!=='historical-forecast-api'||p.formalTrainingEligible!==false||p.label!==o.label||p.period!==o.period||p.observedAt!==o.observedAt||!validFields(p.fields))return false;
 const d=p.maxDistanceKm,n=p.gridCount;
 return Number.isFinite(d)&&d>=0&&d<50&&Number.isInteger(n)&&n>=1&&n<=4&&!(d>15&&n<2)&&p.spatialWeight===(d<=5?1:d<=15?.9:d<=25?.7:d<=35?.4:.2);
}
function validContext(p,o,r){
 const s=p?.selected;
 return p?.id===o.id&&p.formalTrainingEligible===false&&p.label===o.label&&p.period===o.period&&p.observedAt===r.observed_at&&s&&['B-independent-dual','B-independent-ecmwf','B-shared-context','C-shared-distant-context'].includes(s.track)&&Number.isFinite(s.distanceKm)&&s.distanceKm>=0&&s.distanceKm<=20&&Number.isFinite(s.availableAt)&&Number.isFinite(s.fetchedAt)&&s.fetchedAt<=s.availableAt&&s.availableAt<=r.observed_at-1800000&&s.validAt-s.availableAt>=1800000&&Math.abs(s.validAt-r.observed_at)<=1800000&&validFields(s.values);
}
export function auditSamples(observations,historical,contexts,prospectiveWeather=new Map(),{includeSamples=false}={}){
 const byId=new Map(historical.map(x=>[x.id,parse(x.payload)]));
 const byContext=new Map(contexts.filter(x=>x.formal_training_eligible===0&&x.policy==='v50-research-pairing-1').map(x=>[x.observation_id,parse(x.payload)]));
 const rejected={},bump=k=>rejected[k]=(rejected[k]??0)+1;
 const seen=new Set(),ids=new Set(),photos=new Set(),dates=new Set(),events=new Set(),tracks={},matched=[],shadowRows=[];let fogWithArchivedWeather=0;
 for(const r of observations){
  const o=parse(r.payload);
  if(!o||o.id!==r.id||!['sunrise','sunset'].includes(o.period)||!Number.isFinite(r.observed_at)||Date.parse(o.observedAt)!==r.observed_at){bump('invalidMetadata');continue}
  const img=typeof o.imageSha256==='string'&&/^[0-9a-f]{64}$/.test(o.imageSha256)?o.imageSha256:null;
  const key=[r.latitude,r.longitude].every(Number.isFinite)?identity(r,o):null;
  if(ids.has(r.id)||(key&&seen.has(key))||(img&&photos.has(img))){bump('duplicate');continue}
  ids.add(r.id);if(key)seen.add(key);if(img)photos.add(img);
  if(o.label==='fog-obscured'){if(prospectiveWeather.has(r.id))fogWithArchivedWeather++;bump('fogObscuredUnlabelled');continue}
  if(!labels.has(o.label)){bump('unusableLabel');continue}
  if(!key||r.latitude<21.1||r.latitude>27.1||r.longitude<117.4||r.longitude>123||o.lat!==r.latitude||o.lon!==r.longitude){bump('missingOrInvalidLocation');continue}
  const h=byId.get(r.id),c=byContext.get(r.id);
  const track=prospectiveWeather.has(r.id)?'prospective-v5-unreviewed':validHistorical(h,o)?'retrospective-weather':validContext(c,o,r)?c.selected.track:null;
  if(!track){bump('noValidArchivedResearchMatch');continue}
  const date=dayOf(r.observed_at);dates.add(date);events.add(date+':'+o.period);tracks[track]=(tracks[track]??0)+1;
  matched.push({id:r.id,date,event:date+':'+o.period,label:o.label,track});
  // Weather-only exploratory samples: only the actual 80/20 archived/historical tracks.
  // Keep the existing binary visual labels and exact 50 km distance weights, with zero grade promotion.
  if(includeSamples&&o.verified===false&&o.trainingEligible===false&&r.training_eligible===0&&['prospective-v5-unreviewed','retrospective-weather'].includes(track)){
   const p=track==='prospective-v5-unreviewed'?prospectiveWeather.get(r.id):h;
   shadowRows.push({id:r.id,date,event:date+':'+o.period,period:o.period,label:o.label,track,weight:p.spatialWeight,features:Object.fromEntries(fields.map(k=>[k,p.fields[k]])),formalTrainingEligible:false});
  }
 }
 const count=matched.length,positive=matched.filter(x=>x.label==='positive').length,negative=count-positive;
 // A common date is a single holdout group even when it has many sites or two periods.
 const grouped=[...dates].sort(),cutoff=grouped.length>=3?grouped[Math.max(2,Math.floor(grouped.length*.8))]:null;
 const train=cutoff?matched.filter(x=>x.date<cutoff):[],test=cutoff?matched.filter(x=>x.date>=cutoff):[];
 const diverse=x=>new Set(x.map(v=>v.label)).size===2;
 const groupedFeasible=Boolean(cutoff&&train.length>=6&&test.length>=4&&diverse(train)&&diverse(test));
 return {status:'audited-research-evidence',uploadedRows:observations.length,uniqueObservations:ids.size,matchedResearch:count,positive,pointNegative:negative,fogWithArchivedWeather,independentDates:dates.size,independentDatePeriods:events.size,tracks,rejected,groupedValidationFeasible:groupedFeasible,groupedTrain:train.length,groupedTest:test.length,researchBiasEligibility:count>=10&&groupedFeasible?'blocked-no-prospective-A-B-score-evidence':'blocked-insufficient-independent-groups-or-labels',researchLightGBMEligibility:count>=30&&groupedFeasible?'blocked-research-only-not-prospective-A-B-C':'blocked-insufficient-independent-groups-or-labels',weatherOnlyShadowEligibility:count>=30&&groupedFeasible?'eligible-for-independent-weather-only-shadow-test':'blocked-insufficient-independent-groups-or-labels',formalTrainingEligible:0,operationalPromotion:false,providerCalls:0,matchedIds:matched.map(m=>m.id).sort(),...(includeSamples?{shadowRows}: {})};
}
export async function auditDatabase(db,{includeSamples=false}={}){
 const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('v50_observation_candidates','v50_historical_research_pairs','v50_observation_research_pairs','v50_candidate_weather_features','v50_review_replay')").all();
 const names=new Set(tables.results.map(r=>r.name));
 const read=async(table,cols)=>names.has(table)?(await db.prepare('SELECT '+cols+' FROM '+table+' ORDER BY 1 LIMIT 2001').all()).results:[];
 const [o,h,c,f]=await Promise.all([read('v50_observation_candidates','id,event_id,observed_at,latitude,longitude,payload,training_eligible'),read('v50_historical_research_pairs','id,payload'),read('v50_observation_research_pairs','observation_id,policy,payload,formal_training_eligible'),read('v50_candidate_weather_features','*')]);
 if([o,h,c,f].some(x=>x.length>2000))throw Error('Audit bound exceeded; pagination required');
 const observations=new Map(o.map(row=>[row.id,candidateObservation(row,Date.now())]));
 const prospectiveWeather=new Map();let rejectedFeatures=0;
 for(const row of f){try{const weather=await decodeCandidateFeature(row,observations.get(row.id));if(weather)prospectiveWeather.set(row.id,weather);else rejectedFeatures++;}catch{rejectedFeatures++;}}
 // Only fill missing research features for an existing matching candidate. Never change its label.
 if(names.has('v50_review_replay')){
  const fallback=new Map();
  for(const row of await read('v50_review_replay','*')){
   try{
    const p=JSON.parse(await decodeSnapshot(row));
    if(p.formalTrainingEligible===false&&p.weather?.formalTrainingEligible===false&&p.weather.source==='historical-forecast-api'&&p.reviewId)fallback.set(p.reviewId,p);
   }catch{rejectedFeatures++}
  }
  const prior=new Map(h.map(row=>[row.id,parse(row.payload)]));
  for(const row of o){
   const x=observations.get(row.id),p=fallback.get(row.id),meta=parse(row.payload);
   if(!x||!p||!labels.has(x.label)||validHistorical(prior.get(row.id),meta)||prospectiveWeather.has(row.id))continue;
   if(p.identity!==JSON.stringify([x.lat,x.lon,Math.floor(x.observedAt/60000)*60000,x.period]))continue;
   const item={...p.weather,id:x.id,label:x.label,period:x.period,observedAt:meta.observedAt,status:'historical-research-paired'};
   if(validHistorical(item,meta))h.push({id:x.id,payload:JSON.stringify(item)});
  }
 }
 const audit=auditSamples(o,h,c,prospectiveWeather,{includeSamples});delete audit.matchedIds;audit.durableCandidateFeatures=prospectiveWeather.size;audit.rejectedCandidateFeatures=rejectedFeatures;
 const datasetSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([o,h,c,f])))),v=>v.toString(16).padStart(2,'0')).join('');
 return {...audit,datasetSha256,sourceTables:[...names].sort(),missingObservationTable:!names.has('v50_observation_candidates')};
}
export async function dailyLearningAudit(db,now=Date.now(),{force=false}={}){
 const day=dayOf(now);
 const prior=await db.prepare("SELECT day,fingerprint FROM v50_learning_audit WHERE id='latest'").first();
 if(!force&&prior?.day===day)return {status:'already-checked-today',day,providerCalls:0};
 let pairing;try{pairing=await syncCandidateFeatures(db,now)}catch{pairing={status:'blocked-archive-feature-sync',providerCalls:0}}
 const result=await auditDatabase(db);
 const content=JSON.stringify(result);
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content))),v=>v.toString(16).padStart(2,'0')).join('');
 await db.prepare("INSERT INTO v50_learning_audit(id,day,fingerprint,payload,checked_at) VALUES('latest',?,?,?,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day,fingerprint=excluded.fingerprint,payload=excluded.payload,checked_at=excluded.checked_at WHERE excluded.checked_at>=v50_learning_audit.checked_at").bind(day,fingerprint,content,now).run();
 return {...result,candidatePairing:pairing,day,fingerprint,changed:prior?.fingerprint!==fingerprint};
}
