import {cachedSolarScreen,coreIndependentGaps} from './preview_path_lookup.mjs';
import {collectPreview} from './preview_cache.mjs';
import {dailyPaths,dailyTargets} from './preview_daily_paths.mjs';
import {preferredModels} from './preview_model.mjs';

const maxAge=43200000;
const key=({lat,lon})=>`${lat},${lon}`;
function mergeFresh(snapshots,now){
 const coordinates=new Map();
 let latest=null;
 for(const snapshot of snapshots){
  if(!Number.isFinite(snapshot?.fetchedAt)||snapshot.fetchedAt>now||now-snapshot.fetchedAt>maxAge||!Array.isArray(snapshot.records))continue;
  for(const p of snapshot.records){
   if(!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon))continue;
   const id=key(p),record=coordinates.get(id)??{lat:p.lat,lon:p.lon,models:{}};
   for(const model of preferredModels){
    const row=p.models?.[model];
    if(!row)continue;
    const at=Object.hasOwn(row,'v50FetchedAt')?row.v50FetchedAt:snapshot.modelFetchedAt?.[model]??snapshot.fetchedAt;
    if(!Number.isFinite(at)||at>now||now-at>maxAge||at<=(record.models[model]?.v50FetchedAt??-Infinity))continue;
    record.models[model]={...row,v50FetchedAt:at};
    latest=Math.max(latest??at,at);
   }
   if(Object.keys(record.models).length)coordinates.set(id,record);
  }
 }
 return {fetchedAt:latest,records:[...coordinates.values()]};
}
export function planOffshoreGaps(snapshot,shared,events,now=Date.now()){
 const gaps=events.flatMap(event=>coreIndependentGaps(snapshot,event,{now})); // Shared fallback and research tiers cannot enlarge the core request.
 return [...new Map(gaps.map(p=>[p.lat.toFixed(4)+','+p.lon.toFixed(4),[Number(p.lat.toFixed(4)),Number(p.lon.toFixed(4))]])).values()];
}
export async function supplementOffshore(snapshot,shared,events,{now=Date.now(),previous=null,reserve,fetcher=fetch,renewBeforeMs=0,includeDaily=false}={}){
 // Plan for rows expiring soon, but keep originals for fallback and never advance their timestamps.
 const dynamic=includeDaily&&snapshot?.records?.some(r=>preferredModels.some(m=>r.models?.[m]?.hourly?.time?.length));
 // A collection starts a six-hour cooldown. Renew fixed targets that would expire during it.
 if(dynamic)renewBeforeMs=Math.max(renewBeforeMs,6*3600000);
 const oldDaily=new Set(previous?.dailyKeys??[]);
 const fixed=dynamic&&previous?{...previous,records:previous.records.filter(p=>!oldDaily.has(key(p)))}:previous;
 const planningPrior=renewBeforeMs>0&&fixed?.records?{...fixed,records:fixed.records.map(p=>({...p,models:Object.fromEntries(Object.entries(p.models??{}).filter(([model,row])=>now-(row?.v50FetchedAt??previous.modelFetchedAt?.[model]??previous.fetchedAt)<maxAge-renewBeforeMs))}))}:fixed;
 const existing=mergeFresh([snapshot,planningPrior],now);
 const points=planOffshoreGaps(existing,shared,events,now);
 if(!points.length&&!dynamic)return {status:'no-gaps',points,providerCalls:0};
 const retained=mergeFresh([fixed],now);
 const total=new Set([...retained.records.map(key),...points.map(([lat,lon])=>key({lat,lon}))]).size;
 if(total>80||points.some(([lat,lon])=>lat<15||lat>32||lon<110||lon>135))return {status:'blocked-point-budget',points,providerCalls:0};
 if(previous?.cooldownUntil>now||previous?.lastAttemptAt>now-21600000)return {status:'cooldown-or-not-due',points,providerCalls:0};
 const dailyKeys=[];
 if(dynamic){
  // Reserve space for the acceptance grid first. Only forecast coverage is rotated.
  const planned=points.map(([lat,lon])=>({lat,lon}));
  const targets=dailyTargets(existing,now,80-total,planned);
  for(const [lat,lon] of targets){
   if(lat<15||lat>32||lon<110||lon>135)continue;
   const k=key({lat,lon});
   if(retained.records.some(p=>key(p)===k)||planned.some(p=>key(p)===k))continue;
   dailyKeys.push(k);points.push([lat,lon]);
  }
 }
 if(!points.length)return {status:'no-gaps',points,providerCalls:0};
 if(typeof reserve!=='function'||!await reserve(points.length*4))return {status:'blocked-quota',points,providerCalls:0};
 // A rotating grid changes shape. Comparing whole batches can discard every
 // new point when one overlapping row is shorter. Enforce both cooldowns
 // above, then merge successful rows individually with the original stamps.
 const guard=dynamic&&previous?{lastAttemptAt:previous.lastAttemptAt,cooldownUntil:previous.cooldownUntil}:previous;
 const fetched=await collectPreview(points,{now,previous:guard,fetcher});
 // Keep overlapping fresh groups on disk as well as in the verification call.
 // Row acquisition times keep old data from inheriting the newest batch time.
 const merged=mergeFresh([previous,fetched],now);
 const fixedIds=new Set([...retained.records.map(key),...points.map(p=>p.join(','))]);
 const priority=merged.records.filter(p=>fixedIds.has(key(p)));
 const keep=merged.records.filter(p=>!fixedIds.has(key(p))).slice(0,80-priority.length);
 const supplemental={...fetched,...merged,records:priority.concat(keep)};
 if(dynamic)supplemental.dailyKeys=[...new Set([...dailyKeys,...keep.map(key)])];

 const combined=mergeFresh([snapshot,supplemental],now);
 const paths=events.map(event=>cachedSolarScreen(combined,event,{now}).tiers.core300);
 let daily;
 if(dynamic){
  const all=dailyPaths(now);
  const missing=all.map(event=>coreIndependentGaps(combined,event,{now}).length);
  daily={firstEvent:all[0]?.time,requested:dailyKeys.length,paths:all.length,withoutGaps:missing.filter(n=>!n).length};
 }
 return {daily,status:paths.every(p=>p.independentCoverage===1&&Number.isFinite(p.transmission))?'sample-coverage-pass':'blocked-incomplete-coverage',points,supplemental,paths,providerCalls:supplemental.requests??0};
}
