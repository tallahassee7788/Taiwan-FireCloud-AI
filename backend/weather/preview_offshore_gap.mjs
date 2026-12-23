import {cachedSolarScreen,coreIndependentGaps,distanceKm} from './preview_path_lookup.mjs';
import {collectPreview} from './preview_cache.mjs';
import {dailyTargets,dailyPathCohorts,compactTargets} from './preview_daily_paths.mjs';
import {preferredModels,filterModelRowsAtAge,selectForecastAt} from './preview_model.mjs';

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
// Keep the bounded row set that actually covers the greatest number of real
// native-grid samples. Prioritize the next event; preserve the just-ended
// corridor where possible instead of evicting it solely by insertion order.
export function selectDailyRows(base,records,now,slots,fixedEvents=[]){
 if(slots<=0)return [];
 if(records.length<=slots)return records;
 const {primary,following,recent}=dailyPathCohorts(now);
 const gaps=[];
 for(const [events,weight] of [[fixedEvents,1000],[primary,1000],[recent,3],[following,2]]){
  for(const event of events)for(const gap of coreIndependentGaps(base,event,{now}))gaps.push({...gap,time:event.time,weight});
 }
 const choices=records.map(record=>{
  const rows=Object.entries(filterModelRowsAtAge(record.models,now,maxAge)).filter(([,row])=>[row.latitude,row.longitude].every(Number.isFinite)&&distanceKm(record,{lat:row.latitude,lon:row.longitude})<=35);
  const times=new Map(),covers=[];
  for(let i=0;i<gaps.length;i++){
   const g=gaps[i];
   if(!times.has(g.time))times.set(g.time,rows.filter(([m,row])=>Boolean(selectForecastAt({[m]:row},g.time))));
   if(times.get(g.time).some(([,row])=>distanceKm(g,{lat:row.latitude,lon:row.longitude})<=35))covers.push(i);
  }
  return {record,covers,at:Math.max(...rows.map(([,row])=>row.v50FetchedAt??0),0)};
 });
 const covered=new Set(),selected=[];
 while(selected.length<slots&&choices.length){
  let best=-1,score=-1,stamp=-1;
  for(let i=0;i<choices.length;i++){
   const x=choices[i],sum=x.covers.reduce((n,k)=>n+(covered.has(k)?0:gaps[k].weight),0);
   if(sum>score||sum===score&&x.at>stamp){best=i;score=sum;stamp=x.at;}
  }
  const x=choices.splice(best,1)[0];selected.push(x.record);x.covers.forEach(k=>covered.add(k));
 }
 return selected;
}
export async function supplementOffshore(snapshot,shared,events,{now=Date.now(),previous=null,reserve,fetcher=fetch,renewBeforeMs=0,includeDaily=false}={}){
 // Plan for rows expiring soon, but keep originals for fallback and never advance their timestamps.
 const dynamic=includeDaily&&snapshot?.records?.some(r=>preferredModels.some(m=>r.models?.[m]?.hourly?.time?.length));
 // A collection starts a six-hour cooldown. Renew fixed targets that would expire during it.
 if(dynamic)renewBeforeMs=Math.max(renewBeforeMs,6*3600000);
 const oldDaily=new Set(previous?.dailyKeys??[]);
 const fixed=dynamic&&previous?{...previous,records:previous.records.filter(p=>!oldDaily.has(key(p)))}:previous;
 const planningPrior=renewBeforeMs>0&&fixed?.records?{...fixed,records:fixed.records.map(p=>({...p,models:Object.fromEntries(Object.entries(p.models??{}).filter(([model,row])=>now-(row?.v50FetchedAt??previous.modelFetchedAt?.[model]??previous.fetchedAt)<maxAge-renewBeforeMs))}))}:fixed;
 const existing=mergeFresh(dynamic?[snapshot]:[snapshot,planningPrior],now);
 const points=dynamic?compactTargets(events.flatMap(e=>coreIndependentGaps(existing,e,{now})),80):planOffshoreGaps(existing,shared,events,now);
 if(!points.length&&!dynamic)return {status:'no-gaps',points,providerCalls:0};
 const retained=mergeFresh(dynamic?[]:[fixed],now);
 const total=new Set([...retained.records.map(key),...points.map(([lat,lon])=>key({lat,lon}))]).size;
 if(total>80||points.some(([lat,lon])=>lat<15||lat>32||lon<110||lon>135))return {status:'blocked-point-budget',points,providerCalls:0};
 if(previous?.cooldownUntil>now||previous?.lastAttemptAt>now-21600000)return {status:'cooldown-or-not-due',points,providerCalls:0};
 const dailyKeys=[];
 const fixedRequests=points.map(p=>p.join(','));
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
 const fixedIds=new Set([...retained.records.map(key),...fixedRequests]);
 const priority=merged.records.filter(p=>fixedIds.has(key(p)));
 const candidates=merged.records.filter(p=>!fixedIds.has(key(p)));
 let keep=dynamic?selectDailyRows(mergeFresh([snapshot,{fetchedAt:merged.fetchedAt,records:priority}],now),candidates,now,80-priority.length,events):candidates.slice(0,80-priority.length);
 if(dynamic&&fetched?.records?.length){
  // A full fresh next-event plan must not be degraded by retention of the
  // previous corridor. Compare real model-native coverage, not request points.
  const freshIds=new Set(fetched.records.map(key));
  const fresh=candidates.filter(p=>freshIds.has(key(p)));
  const current=priority.concat(keep),alternative=priority.concat(fresh).slice(0,80);
  const primary=dailyPathCohorts(now).primary;
  const quality=records=>{
   const c=mergeFresh([snapshot,{fetchedAt:merged.fetchedAt,records}],now);
   const misses=events.filter(e=>coreIndependentGaps(c,e,{now}).length).length+primary.filter(e=>coreIndependentGaps(c,e,{now}).length).length;
   return misses;
  };
  if(quality(alternative)<quality(current)){
   const chosen=new Set(alternative.map(key));
   const extras=keep.filter(p=>!chosen.has(key(p))).slice(0,80-alternative.length);
   keep=alternative.filter(p=>!fixedIds.has(key(p))).concat(extras);
  }
 }
 const supplemental={...fetched,...merged,records:priority.concat(keep)};
 if(dynamic)supplemental.dailyKeys=keep.map(key);

 const combined=mergeFresh([snapshot,supplemental],now);
 const paths=events.map(event=>cachedSolarScreen(combined,event,{now}).tiers.core300);
 let daily;
 if(dynamic){
  const {primary:all,following,recent}=dailyPathCohorts(now);
  const audit=events=>({paths:events.length,withoutGaps:events.filter(event=>coreIndependentGaps(combined,event,{now}).length===0).length});
  daily={firstEvent:all[0]?.time,requested:dailyKeys.length,...audit(all),following:audit(following),recent:audit(recent)};
 }
 return {daily,status:paths.every(p=>p.independentCoverage===1&&Number.isFinite(p.transmission))&&(!daily||daily.paths===74&&daily.withoutGaps===74)?'sample-coverage-pass':'blocked-incomplete-coverage',points,supplemental,paths,providerCalls:supplemental.requests??0};
}
