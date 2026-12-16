import {encodeSnapshot,decodeSnapshot} from './compression.mjs';
import {distanceKm} from '../weather/preview_path_lookup.mjs';
import {fields,selectBlendedForecast} from '../weather/preview_model.mjs';
const H=3600000,DAY=24*H;
// Retain enough prospective history for the trainer's >=10 distinct-date gate.
// The six-hour refresh guard bounds this to at most four snapshots per day.
export const EVIDENCE_RETENTION_DAYS=21, EVIDENCE_MAX_SNAPSHOTS=96;
const PAIR_BATCH=8;
export async function archiveCurrent(db,payload,owner,now=Date.now()){
 const snapshot=JSON.parse(payload);
 if(!snapshot.records?.length||!Number.isFinite(snapshot.fetchedAt)||snapshot.fetchedAt>now||now-snapshot.fetchedAt>12*H)return {status:'blocked-stale-or-empty'};
 const capacity=await db.prepare("SELECT id FROM v50_weather WHERE id='current'").all();
 if(!Number.isSafeInteger(capacity.meta?.size_after)||capacity.meta.size_after<=0||capacity.meta.size_after>=398000000)return {status:'blocked-capacity'};
 const c=await encodeSnapshot(payload);
 // First real durable availability is the insertion time, not an earlier fetchedAt.
 await db.prepare("INSERT INTO v50_forecast_evidence(fetched_at,available_at,data,original_bytes,compressed_bytes,sha256) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?) ON CONFLICT(fetched_at) DO NOTHING").bind(snapshot.fetchedAt,now,c.data,c.originalBytes,c.compressedBytes,c.sha256,owner).run();
 const row=await db.prepare("SELECT * FROM v50_forecast_evidence WHERE fetched_at=?").bind(snapshot.fetchedAt).first();
 if(!row||row.available_at<row.fetched_at||row.available_at>now)throw Error('Forecast evidence availability invalid');
 const restored=JSON.parse(await decodeSnapshot(row));
 if(restored.fetchedAt!==snapshot.fetchedAt||!restored.records?.length)throw Error('Forecast evidence failed round trip');
 // Bounded preview-only archive, no production reads/writes.
 await db.prepare("DELETE FROM v50_forecast_evidence WHERE available_at<? AND EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?)").bind(now-EVIDENCE_RETENTION_DAYS*DAY,owner).run();
 await db.prepare("DELETE FROM v50_forecast_evidence WHERE fetched_at NOT IN (SELECT fetched_at FROM v50_forecast_evidence ORDER BY available_at DESC LIMIT ?) AND EXISTS(SELECT 1 FROM v50_lock WHERE id='refresh' AND owner=?)").bind(EVIDENCE_MAX_SNAPSHOTS,owner).run();
 return {status:'real-prospective-archive-pass',fetchedAt:row.fetched_at,availableAt:row.available_at,records:restored.records.length,sha256:row.sha256};
}
function eligibleObservation(o,now){return !(o?.verified!==true||!['sunrise','sunset'].includes(o.period)||!Number.isInteger(o.grade)||o.grade<0||o.grade>5||![o.lat,o.lon,o.observedAt].every(Number.isFinite)||o.observedAt>now||o.lat<21.1||o.lat>27.1||o.lon<117.4||o.lon>123);}
function prospective(a,o){return Number.isFinite(a.availableAt)&&Number.isFinite(a.snapshot?.fetchedAt)&&a.snapshot.fetchedAt<=a.availableAt&&a.availableAt<=o.observedAt-H&&a.snapshot.fetchedAt>=o.observedAt-DAY&&/^[a-f0-9]{64}$/.test(a.sha256);}
function better(candidate,best){return candidate&&(!best||candidate.rank<best.rank||candidate.rank===best.rank&&candidate.availableAt>best.availableAt);}
export function pairObservation(archives,o,now=Date.now()){
 if(!eligibleObservation(o,now))return null;
 const location={lat:o.lat,lon:o.lon};
 let best=null;
 for(const a of archives){
  if(!prospective(a,o))continue;
  const byHour=new Map();
  for(const r of a.snapshot.records??[]){
   const e=r.models?.ecmwf_ifs,g=r.models?.gfs_seamless;
   if(!e||!g||![e.latitude,e.longitude,g.latitude,g.longitude].every(Number.isFinite))continue;
   const km=Math.max(distanceKm(location,{lat:e.latitude,lon:e.longitude}),distanceKm(location,{lat:g.latitude,lon:g.longitude}));
   if(km>=50)continue;
   for(const t of e.hourly?.time??[]){
    const validAt=Date.parse(t+'+08:00'),offset=Math.abs(validAt-o.observedAt);
    if(!Number.isFinite(validAt)||offset>H/2||validAt-a.availableAt<H)continue;
    const selected=selectBlendedForecast(r.models,t);
    if(selected?.fusion!=='ecmwf80-gfs20')continue;
    const key=[e.latitude,e.longitude,g.latitude,g.longitude].join(',');
    if(!byHour.has(validAt))byHour.set(validAt,new Map());
    const group=byHour.get(validAt);
    if(!group.has(key))group.set(key,{km,values:selected.values});
   }
  }
  for(const [validAt,group] of byHour){
   const nearest=[...group.values()].sort((x,y)=>x.km-y.km).slice(0,4);
   const direct=nearest[0].km<=5;
   const nodes=direct?nearest.slice(0,1):nearest;
   // Beyond 15 km require multiple distinct native-grid pairs.
   if(!direct&&nodes[0].km>15&&nodes.length<2)continue;
   const weights=nodes.map(n=>1/Math.max(1,n.km)**2),sum=weights.reduce((x,y)=>x+y,0);
   const km=nodes.reduce((v,n,i)=>v+n.km*weights[i],0)/sum;
   const maxKm=Math.max(...nodes.map(n=>n.km));
   const spatialWeight=maxKm<=5?1:maxKm<=15?.9:maxKm<=25?.7:maxKm<=35?.4:.2;
   const rank=km/50+Math.abs(validAt-o.observedAt)/(H/2);
   const candidate={rank,availableAt:a.availableAt,fetchedAt:a.snapshot.fetchedAt,validAt,observedAt:o.observedAt,period:o.period,grade:o.grade,fields:Object.fromEntries(fields.map(k=>[k,nodes.reduce((v,n,i)=>v+n.values[k]*weights[i],0)/sum])),distanceKm:km,maxDistanceKm:maxKm,spatialWeight,spatialMethod:direct?'nearest-native-grid':nodes.length>1?'idw-native-grid':'nearby-native-grid',gridCount:nodes.length,archiveSha256:a.sha256,fusion:'ecmwf80-gfs20'};
   if(better(candidate,best))best=candidate;
  }
 }
 return best;
}
export async function pairArchived(db,observations,now=Date.now()){
 if(!Array.isArray(observations)||observations.length>500)throw Error('Invalid observation bound');
 const unique=new Map();
 for(const o of observations){const k=JSON.stringify([o?.lat,o?.lon,o?.observedAt,o?.period]);if(!unique.has(k))unique.set(k,o);}
 const valid=[...unique.values()].filter(o=>eligibleObservation(o,now));
 // First read metadata only; never load all compressed archives into memory.
 const meta=await db.prepare("SELECT fetched_at,available_at,sha256 FROM v50_forecast_evidence ORDER BY available_at DESC LIMIT ?").bind(EVIDENCE_MAX_SNAPSHOTS).all();
 const states=valid.map(o=>({o,best:null,prior:false}));
 const needed=meta.results.filter(r=>states.some(s=>prospective({availableAt:r.available_at,snapshot:{fetchedAt:r.fetched_at},sha256:r.sha256},s.o)));
 for(const s of states)s.prior=needed.some(r=>prospective({availableAt:r.available_at,snapshot:{fetchedAt:r.fetched_at},sha256:r.sha256},s.o));
 for(let i=0;i<needed.length;i+=PAIR_BATCH){
  const ids=needed.slice(i,i+PAIR_BATCH).map(r=>r.fetched_at);
  const rows=await db.prepare("SELECT * FROM v50_forecast_evidence WHERE fetched_at IN ("+ids.map(()=>'?').join(',')+")").bind(...ids).all();
  if(rows.results.length!==ids.length)throw Error('Archive changed during pairing; retry with stable snapshot');
  for(const r of rows.results){
   const snapshot=JSON.parse(await decodeSnapshot(r));
   if(snapshot.fetchedAt!==r.fetched_at)throw Error('Archive identity mismatch');
   const a={snapshot,availableAt:r.available_at,sha256:r.sha256};
   for(const s of states){if(!prospective(a,s.o))continue;const c=pairObservation([a],s.o,now);if(better(c,s.best))s.best=c;}
  }
 }
 const pairs=states.map(s=>s.best).filter(Boolean);
 const diagnostics={invalidOrUnverified:unique.size-valid.length,noProspectiveArchive:states.filter(s=>!s.prior).length,noCompatibleGridHourOrBlend:states.filter(s=>s.prior&&!s.best).length,matched:pairs.length,retentionDays:EVIDENCE_RETENTION_DAYS,maxSnapshots:EVIDENCE_MAX_SNAPSHOTS};
 return {status:pairs.length?'real-pairs-available':'blocked-no-real-pairs',archiveCount:meta.results.length,observations:unique.size,pairs,diagnostics};
}
