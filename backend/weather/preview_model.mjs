export const models=['ecmwf_ifs','ecmwf_ifs025','gfs_seamless'];
export const fields=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','precipitation','relative_humidity_2m'];
export function validate(record, required=fields){const h=record?.hourly;return !!h?.time?.length&&required.every(f=>Array.isArray(h[f])&&h[f].length===h.time.length&&h[f].some(Number.isFinite));}
export function score({low,mid,high,transmission,visibility,rain}){const v=[low,mid,high,transmission,visibility,rain];if(!v.every(Number.isFinite)||[low,mid,high].some(x=>x<0||x>100)||transmission<0||transmission>1||visibility<0||rain<0)return null;const cloud=1-Math.exp(-(high+0.65*mid)/35);return Math.round(100*cloud*transmission*Math.pow(1-low/100,0.7)*(.35+.65*Math.min(1,visibility/20000))*Math.exp(-rain));}
export async function probe(model){const q=new URLSearchParams({latitude:'24.15',longitude:'120.65',models:model,hourly:fields.join(','),forecast_days:'1',timezone:'Asia/Taipei'});const r=await fetch('https://api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(25000)});if(r.status===429)throw Error('429: stop all probes');if(!r.ok)return {model,ok:false,status:r.status,reason:(await r.text()).slice(0,400)};const j=await r.json();return {model,ok:validate(j),fields:Object.fromEntries(fields.map(f=>[f,j.hourly?.[f]?.filter(Number.isFinite).length||0]))};}

export const preferredModels=['ecmwf_ifs','gfs_seamless'];
// No network calls here: consume existing shared-cache records only.
export function selectForecast(records,time){
 for(const model of [...preferredModels,'shared_unattributed']){
  const h=records?.[model]?.hourly;
  const i=h?.time?.indexOf(time)??-1;
  if(i<0)continue;
  const v=Object.fromEntries(fields.map(k=>[k,h[k]?.[i]]));
  if(!fields.every(k=>Number.isFinite(v[k])))continue;
  if(fields.filter(k=>k.startsWith('cloud_cover')||k==='relative_humidity_2m').some(k=>v[k]<0||v[k]>100)||v.visibility<0||v.precipitation<0)continue;
  return {model,time,values:v,fallback:model!==preferredModels[0]};
 }
 return null;
}
// Geometric ray altitude relative to a spherical Earth, excluding refraction.
export function rayAltitude(distanceM,elevationDeg,observerAltitudeM=0){
 if(![distanceM,elevationDeg,observerAltitudeM].every(Number.isFinite)||distanceM<0||distanceM>800000||Math.abs(elevationDeg)>90||observerAltitudeM<0)return null;
 const R=6371000,r=R+observerAltitudeM;
 return Math.hypot(r+distanceM*Math.sin(elevationDeg*Math.PI/180),distanceM*Math.cos(elevationDeg*Math.PI/180))-R;
}

 // Compare only matching coordinates and valid times; unknown stays unknown.
export function compareScores(baseline,preview){
 const key=p=>JSON.stringify([p.lat,p.lon,p.time]);
 const old=new Map(baseline.map(p=>[key(p),p]));
 return preview.map(p=>{const b=old.get(key(p));const valid=x=>Number.isFinite(x)&&x>=0&&x<=100;return {...p,baseline:valid(b?.score)?b.score:null,delta:valid(b?.score)&&valid(p.score)?p.score-b.score:null};});
}
 // Pure terrain screening; sample distance is horizontal tangent distance.
export function terrainScreen(samples,elevationDeg,observerAltitudeM){
 if(!Array.isArray(samples)||!samples.length)return {status:'unknown'};
 let unknown=false;
 for(const s of samples){
  if(!Number.isFinite(s?.distanceM)||s.distanceM<=0||s.distanceM>800000||!Number.isFinite(s?.terrainM)){unknown=true;continue;}
  const angle=elevationDeg*Math.PI/180;
  if(!Number.isFinite(angle)||Math.abs(elevationDeg)>=90){unknown=true;continue;}
  const h=rayAltitude(s.distanceM/Math.cos(angle),elevationDeg,observerAltitudeM);
  if(h===null){unknown=true;continue;}
  if(s.terrainM>=h)return {status:'blocked',distanceM:s.distanceM};
 }
 return {status:unknown?'unknown':'clear-at-samples'};
}

// Experimental sensitivity candidate only. Never substitutes unknown transmission.
// Low-cloud illumination must be independently established; otherwise retain baseline.
export function scoreIlluminationCandidate(input,{lowCloudIllumination=null}={}){
 const baseline=score(input);
 if(baseline===null)return {baseline:null,candidate:null,status:'unknown-input'};
 if(!Number.isFinite(lowCloudIllumination)||lowCloudIllumination<0||lowCloudIllumination>1)return {baseline,candidate:baseline,status:'baseline-only'};
 const {low,mid,high,transmission,visibility,rain}=input;
 const upper=(1-Math.exp(-(high+0.65*mid)/35))*Math.pow(1-low/100,0.7);
 const lower=(1-Math.exp(-low/35))*lowCloudIllumination;
 const candidate=Math.round(100*Math.min(1,upper+lower)*transmission*(.35+.65*Math.min(1,visibility/20000))*Math.exp(-rain));
 return {baseline,candidate,status:'experimental-not-calibrated'};
}

// Experimental feature fusion: ECMWF primary; GFS is auxiliary only where both
// complete records refer to the identical valid hour. Missing data stays unknown.
export function selectBlendedForecast(records,time){
 const primary=selectForecast(records,time);
 if(!primary)return null;
 if(primary.model==='shared_unattributed')return {...primary,fusion:'shared-unattributed',ecmwfWeight:null};
 const g=selectForecast({gfs_seamless:records?.gfs_seamless},time);
 if(primary.fallback||!g)return {...primary,fusion:primary.fallback?'gfs-fallback':'ecmwf-only',ecmwfWeight:primary.fallback?0:1};
 const values=Object.fromEntries(fields.map(k=>[k,.8*primary.values[k]+.2*g.values[k]]));
 return {...primary,values,fusion:'ecmwf80-gfs20',ecmwfWeight:.8};
}

// Use one identical event-valid-time selector for local scores and sunward paths.
// Both forecast hours must come from the same blend; never interpolate across model fallback.
export function forecastEventHours(time){
 if(typeof time!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(time))return null;
 const target=Date.parse(time+'+08:00');
 if(!Number.isFinite(target))return null;
 const lower=Math.floor(target/3600000)*3600000;
 const local=t=>new Date(t+28800000).toISOString().slice(0,16);
 return {hour:local(lower),nextHour:local(lower+3600000),fraction:(target-lower)/3600000};
}
export function selectForecastAt(records,time){
 const hours=forecastEventHours(time);
 if(!hours)return null;
 const {hour,nextHour,fraction}=hours;
 const first=selectBlendedForecast(records,hour);
 if(!first)return null;
 const next=fraction>0?selectBlendedForecast(records,nextHour):null;
 const interpolated=!!next&&next.model===first.model&&next.fusion===first.fusion;
 // The hourly precipitation amount belongs to the interval ending at nextHour. Do not interpolate accumulated rain.
 if(fraction>0&&!interpolated)return null;
 return {...first,values:interpolated?Object.fromEntries(Object.entries(first.values).map(([k,x])=>[k,k==='precipitation'?next.values[k]:x+(next.values[k]-x)*fraction])):first.values,forecastTime:hour,forecastTimeEnd:interpolated?nextHour:hour,temporalMethod:interpolated?'linear-hourly':'exact-hour'};
}

// Zero predicted upper cloud is not evidence that a dawn photograph will show no color.
// Preserve the existing index and expose this blind spot until independently calibrated.
export function cloudScoreQuality(values){
 if(!values||!['cloud_cover_low','cloud_cover_mid','cloud_cover_high'].every(k=>Number.isFinite(values[k])&&values[k]>=0&&values[k]<=100))return 'missing-model-data';
 if(values.cloud_cover_mid===0&&values.cloud_cover_high===0)return 'upper-cloud-zero-unresolved';
 return 'upper-cloud-model-proxy';
}

// Standalone research signal for potentially sunlit low clouds. A separate
// cloud-origin path is required; ground-ray fallback must never be substituted.
// This candidate is not added to the operational score or used for training.
export function lowCloudResearchSignal(values,path){
 const v=[values?.cloud_cover_low,values?.visibility,values?.precipitation];
 const t=path?.relevantProxy?.transmission;
 if(!v.every(Number.isFinite)||v[0]<0||v[0]>100||v[1]<0||v[2]<0||path?.relevantProxy?.status!=='experimental-fixed-layer-proxy'||!Number.isFinite(t)||t<0||t>1)return {status:'insufficient-model-layer-path',score:null};
 return {status:'experimental-unvalidated-low-cloud-proxy',score:Math.round(100*(1-Math.exp(-v[0]/35))*t*(.35+.65*Math.min(1,v[1]/20000))*Math.exp(-v[2])),note:'Fixed 1 km cloud-origin proxy; no observed cloud height, terrain or calibration'};
}

// New guarded refreshes attach per-model acquisition time to each row. Old cached rows
// keep their existing snapshot-level freshness semantics; no fabricated timestamps.
export function filterModelRowsAtAge(models,now,maxAgeMs){
 return Object.fromEntries(Object.entries(models||{}).filter(([,row])=>!Object.hasOwn(row||{},'v50FetchedAt')||(Number.isFinite(row.v50FetchedAt)&&row.v50FetchedAt<=now&&now-row.v50FetchedAt<=maxAgeMs)));
}
