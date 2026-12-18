// Single cached-data warning per Taiwan date/period: no network or system notification.
// "confidence" describes input support, never a calibrated likelihood.
const H=3600000;
export const WARNING_MIN_SCORE=60; // existing V5 photography advice threshold
const eventTime=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(x)?Date.parse(x+'+08:00'):NaN;
const fresh=(t,n)=>Number.isFinite(t)&&t<=n&&n-t<=6*H;
export function evaluatePreviewWarning({date,period,source,fetchedAt,modelFetchedAt,candidates,now=Date.now()}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date??'')||!['sunrise','sunset'].includes(period))return {status:'invalid-selection'};
 const key=date+'|'+period;
 if(source!=='independent'||!fresh(fetchedAt,now))return {status:'not-current',key};
 const eligible=(Array.isArray(candidates)?candidates:[]).filter(p=>{
  const t=eventTime(p.event),modelAt=modelFetchedAt?.[p.model]??fetchedAt;
  return p.event?.slice(0,10)===date&&Number.isFinite(t)&&t>=now&&t-now<=24*H&&Number.isFinite(p.s)&&p.s>=0&&p.s<=100&&Number.isFinite(p.lat)&&p.lat>=20&&p.lat<=28&&Number.isFinite(p.lon)&&p.lon>=116&&p.lon<=124&&p.screenKind==='800km'&&['ecmwf_ifs','gfs_seamless'].includes(p.model)&&fresh(modelAt,now);
 }).sort((a,b)=>b.s-a.s||a.lat-b.lat||a.lon-b.lon);
 if(!eligible.length)return {status:'insufficient-current-path',key};
 const p=eligible[0],modelAt=modelFetchedAt?.[p.model]??fetchedAt,otherAt=modelFetchedAt?.gfs_seamless??fetchedAt;
 const dual=p.fusion==='ecmwf80-gfs20'&&fresh(otherAt,now);
 const confidence=dual&&p.independentPathCoverage===1?'higher-input-support':'limited-input-support';
 const oldestInput=dual?Math.min(modelAt,otherAt):modelAt;
 const severity=p.s>=90?'very-high':p.s>=80?'high':p.s>=60?'elevated':'below-threshold';
 return {status:p.s>=WARNING_MIN_SCORE?'warning':'below-threshold',key,score:p.s,lat:p.lat,lon:p.lon,event:p.event,confidence,source:p.model,fusion:p.fusion,ageMinutes:Math.max(0,Math.round((now-oldestInput)/60000)),severity,qualifiedPoints:eligible.length,highPoints:eligible.filter(q=>q.s>=WARNING_MIN_SCORE).length};
}
// Deduplicate only repeated announcements, not the visible current index. State
// is bounded to the four currently selectable dates and never promoted as evidence.
export function dedupePreviewWarning(result,prior,now=Date.now()){
 const entries=Object.fromEntries(Object.entries(prior??{}).filter(([k,v])=>/^\d{4}-\d{2}-\d{2}\|(sunrise|sunset)$/.test(k)&&Number.isFinite(v?.at)&&v.at<=now&&now-v.at<=4*24*H));
 if(result.status!=='warning')return {announce:false,state:entries};
 const prev=entries[result.key];
 const movement=prev?111.2*Math.hypot(result.lat-prev.lat,(result.lon-prev.lon)*Math.cos(result.lat*Math.PI/180)):Infinity;
 const announce=!prev||prev.severity!==result.severity||movement>=50||Math.abs(result.score-prev.score)>=10;
 if(announce)entries[result.key]={at:now,severity:result.severity,lat:result.lat,lon:result.lon,score:result.score};
 return {announce,state:Object.fromEntries(Object.entries(entries).sort((a,b)=>b[1].at-a[1].at).slice(0,8))};
}
