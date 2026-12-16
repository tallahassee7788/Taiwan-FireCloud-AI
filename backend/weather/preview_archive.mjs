const validScore=x=>Number.isFinite(x)&&x>=0&&x<=100;
const key=p=>JSON.stringify([p.lat,p.lon,p.time]);
export function archiveForecast(rows,issuedAt){
 if(!Number.isFinite(issuedAt))throw Error('Invalid issue time');
 return rows.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&validScore(p.baseline)&&validScore(p.score)&&Number.isFinite(Date.parse(p.time+'+08:00'))&&Date.parse(p.time+'+08:00')-issuedAt>=3600000&&Number.isFinite(p.fetchedAt)&&p.fetchedAt<=issuedAt&&['ecmwf_ifs','gfs_seamless'].includes(p.model)).map(p=>({...p,issuedAt,leadMinutes:(Date.parse(p.time+'+08:00')-issuedAt)/60000}));
}
export function evaluatePaired(archive,observations){
 const obs=new Map(observations.filter(p=>validScore(p.observed)&&Number.isFinite(p.observedAt)&&Math.abs(p.observedAt-Date.parse(p.time+'+08:00'))<=3600000).map(p=>[key(p),p]));
 const selected=new Map();
 for(const p of archive){const k=key(p);if(!archiveForecast([p],p.issuedAt).length||!obs.has(k)||obs.get(k).observedAt<=p.issuedAt)continue;if(!selected.has(k)||selected.get(k).issuedAt<p.issuedAt)selected.set(k,p);}
 const pairs=[...selected.values()].map(p=>({...p,observed:obs.get(key(p)).observed}));
 const days=new Set(pairs.map(p=>p.time.slice(0,10))).size;
 const mae=k=>pairs.length?pairs.reduce((s,p)=>s+Math.abs(p[k]-p.observed),0)/pairs.length:null;
 const leadBands=[[60,360],[360,1440],[1440,4321]].map(([min,max])=>{const rows=pairs.filter(p=>p.leadMinutes>=min&&p.leadMinutes<max);return {minMinutes:min,maxMinutesExclusive:max,count:rows.length,baselineMAE:rows.length?rows.reduce((s,p)=>s+Math.abs(p.baseline-p.observed),0)/rows.length:null,previewMAE:rows.length?rows.reduce((s,p)=>s+Math.abs(p.score-p.observed),0)/rows.length:null};});
 return {count:pairs.length,days,baselineMAE:mae('baseline'),previewMAE:mae('score'),leadBands,status:days>=30?'initial-comparison':'insufficient-observation-days'};
}

 // Candidate matching only; does not change existing evaluation or promote a model.
export function matchVerifiedObservation(archive,observation,{maxKm=5,maxMinutes=30}={}){
 if(!Number.isFinite(maxKm)||maxKm<=0||maxKm>5||!Number.isFinite(maxMinutes)||maxMinutes<=0||maxMinutes>30)throw Error('Invalid matching bounds');
 const o=observation;
 if(o?.verified!==true||!validScore(o.observed)||![o.lat,o.lon,o.observedAt].every(Number.isFinite)||Math.abs(o.lat)>90||Math.abs(o.lon)>180||typeof o.eventId!=='string'||!o.eventId.trim())return null;
 const rad=Math.PI/180;
 const candidates=archive.flatMap(p=>{
 if(!archiveForecast([p],p.issuedAt).length||Math.abs(p.lat)>90||Math.abs(p.lon)>180||o.observedAt-p.issuedAt<3600000)return [];
 const dt=Math.abs(Date.parse(p.time+'+08:00')-o.observedAt)/60000;
 const h=Math.sin((p.lat-o.lat)*rad/2)**2+Math.cos(o.lat*rad)*Math.cos(p.lat*rad)*Math.sin((p.lon-o.lon)*rad/2)**2;
 const km=12742*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
 return km<=maxKm&&dt<=maxMinutes?[{forecast:p,distanceKm:km,timeOffsetMinutes:dt}]:[];
 }).sort((a,b)=>a.distanceKm/maxKm+a.timeOffsetMinutes/maxMinutes-b.distanceKm/maxKm-b.timeOffsetMinutes/maxMinutes||b.forecast.issuedAt-a.forecast.issuedAt);
 return candidates.length?{...candidates[0],eventId:o.eventId,observed:o.observed,observedAt:o.observedAt,status:'candidate-match-not-training-approved'}:null;
}
