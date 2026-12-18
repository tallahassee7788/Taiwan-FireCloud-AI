// Read-only, bounded replay of already stored V5 forecast snapshots.
// Never creates an archive, requests a provider, or treats retrospective data as training evidence.
import {decodeSnapshot} from './compression.mjs';
import {selectForecastAt} from '../weather/preview_model.mjs';
const H=3600000,DAY=24*H;
export function historyWindow(date,period,now=Date.now()){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!['sunrise','sunset'].includes(period))return null;
 const start=Date.parse(date+'T00:00:00+08:00'),today=Math.floor((now+8*H)/DAY)*DAY-8*H;
 if(!Number.isFinite(start)||new Date(start+8*H).toISOString().slice(0,10)!==date||start>=today||today-start>21*DAY)return null;
 // Wide target windows cover Taiwan's seasonal dawn/dusk; browser calculates each location's event.
 const hour=period==='sunrise'?6:18,earliest=start+(period==='sunrise'?4:15)*H;
 return {start,earliest,target:start+hour*H,min:start-2*DAY,max:Math.min(now,start+2*DAY),date,period};
}
function coverage(snapshot,w){
 if(!Array.isArray(snapshot?.records)||snapshot.records.length===0||snapshot.records.length>80||!Number.isFinite(snapshot.fetchedAt)||snapshot.fetchedAt<w.min||snapshot.fetchedAt>w.max)return 0;
 const time=w.date+'T'+(w.period==='sunrise'?'06:00':'18:00');
 const local=snapshot.records.filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lon)&&r.lat>=20&&r.lat<=28&&r.lon>=116&&r.lon<=124);
 return local.filter(r=>selectForecastAt(r.models,time)).length;
}
export async function readHistory(db,date,period,now=Date.now()){
 const w=historyWindow(date,period,now);
 if(!w)return {status:'invalid-date-or-period',providerCalls:0};
 const meta=(await db.prepare("SELECT fetched_at,available_at,sha256 FROM v50_forecast_evidence WHERE fetched_at>=? AND fetched_at<=? ORDER BY available_at DESC LIMIT 16").bind(w.min,w.max).all()).results??[];
 const valid=meta.filter(r=>Number.isFinite(r.available_at)&&r.available_at>=r.fetched_at&&r.available_at<=now&&/^[0-9a-f]{64}$/.test(r.sha256));
 const pre=r=>r.available_at<=w.earliest;
 valid.sort((a,b)=>Number(pre(b))-Number(pre(a))||(pre(a)?b.available_at-a.available_at:Math.abs(a.fetched_at-w.target)-Math.abs(b.fetched_at-w.target)));
 let best=null;
 for(const m of valid.slice(0,12)){
  try{
   const row=await db.prepare("SELECT * FROM v50_forecast_evidence WHERE fetched_at=?").bind(m.fetched_at).first();
   if(!row||row.sha256!==m.sha256||row.available_at!==m.available_at)continue;
   const snap=JSON.parse(await decodeSnapshot(row));
   if(snap.fetchedAt!==m.fetched_at)continue;
   const count=coverage(snap,w);
   if(count>0){
    const candidate={snap,count,provenance:pre(m)?'archived-before-event-window':'archived-historical-review',availableAt:m.available_at,archiveSha256:m.sha256};
    // Prefer a reasonably populated prospective archive, otherwise maximize actual coverage.
    if(!best||count>best.count&&best.count<50)best=candidate;
    if(count>=50)break;
   }
  }catch{/* corrupt archive never crosses the display boundary */}
 }
 if(!best||best.count<50){
  try{
   const row=await db.prepare("SELECT payload FROM v50_weather WHERE id='current'").first(),snap=JSON.parse(row?.payload??'null'),count=coverage(snap,w);
   if(count>0&&(!best||count>best.count))best={snap,count,provenance:'retained-cache-historical-review',availableAt:null,archiveSha256:null};
  }catch{}
 }
 if(!best)return {status:'no-compatible-history',date,period,providerCalls:0};
 return {status:'historical-review',date,period,source:'historical-independent',fetchedAt:best.snap.fetchedAt,availableAt:best.availableAt,archiveSha256:best.archiveSha256,provenance:best.provenance,matchedRecords:best.count,records:best.snap.records,providerCalls:0};
}
