import {cachedSolarScreen,coreIndependentGaps} from './preview_path_lookup.mjs';
import {collectPreview} from './preview_cache.mjs';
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
export async function supplementOffshore(snapshot,shared,events,{now=Date.now(),previous=null,reserve,fetcher=fetch,renewBeforeMs=0}={}){
 // Plan for rows expiring soon, but keep originals for fallback and never advance their timestamps.
 const planningPrior=renewBeforeMs>0&&previous?.records?{...previous,records:previous.records.map(p=>({...p,models:Object.fromEntries(Object.entries(p.models??{}).filter(([model,row])=>now-(row?.v50FetchedAt??previous.modelFetchedAt?.[model]??previous.fetchedAt)<maxAge-renewBeforeMs))}))}:previous;
 const existing=mergeFresh([snapshot,planningPrior],now);
 const points=planOffshoreGaps(existing,shared,events,now);
 if(!points.length)return {status:'no-gaps',points,providerCalls:0};
 const retained=mergeFresh([previous],now);
 const total=new Set([...retained.records.map(key),...points.map(([lat,lon])=>key({lat,lon}))]).size;
 if(total>80||points.some(([lat,lon])=>lat<15||lat>32||lon<110||lon>135))return {status:'blocked-point-budget',points,providerCalls:0};
 if(previous?.cooldownUntil>now||previous?.lastAttemptAt>now-21600000)return {status:'cooldown-or-not-due',points,providerCalls:0};
 if(typeof reserve!=='function'||!await reserve(points.length*4))return {status:'blocked-quota',points,providerCalls:0};
 const fetched=await collectPreview(points,{now,previous,fetcher});
 // Keep overlapping fresh groups on disk as well as in the verification call.
 // Row acquisition times keep old data from inheriting the newest batch time.
 const supplemental={...fetched,...mergeFresh([previous,fetched],now)};
 const combined=mergeFresh([snapshot,supplemental],now);
 const paths=events.map(event=>cachedSolarScreen(combined,event,{now}).tiers.core300);
 return {status:paths.every(p=>p.independentCoverage===1&&Number.isFinite(p.transmission))?'sample-coverage-pass':'blocked-incomplete-coverage',points,supplemental,paths,providerCalls:supplemental.requests??0};
}
