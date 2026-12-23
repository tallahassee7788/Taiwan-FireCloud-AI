import {cachedSolarScreen,coreIndependentGaps,distanceKm} from './preview_path_lookup.mjs';
import {collectPreview} from './preview_cache.mjs';
import {dailyPathCohorts,compactTargets} from './preview_daily_paths.mjs';
import {preferredModels,filterModelRowsAtAge,selectForecastAt} from './preview_model.mjs';

const maxAge=43200000;
const requestLimit=80,retentionLimit=160;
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
 for(const [events,weight] of [[fixedEvents,1000],[primary,100],[recent,3],[following,100]]){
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
export async function supplementOffshore(snapshot,shared,events,{now=Date.now(),previous=null,reserve,fetcher=fetch,renewBeforeMs=0,includeDaily=false,persistSupplement=null}={}){
 // Plan for rows expiring soon, but keep originals for fallback and never advance their timestamps.
 const dynamic=includeDaily&&snapshot?.records?.some(r=>preferredModels.some(m=>r.models?.[m]?.hourly?.time?.length));
 // A collection starts a six-hour cooldown. Renew fixed targets that would expire during it.
 if(dynamic)renewBeforeMs=Math.max(renewBeforeMs,6*3600000);
 const oldDaily=new Set(previous?.dailyKeys??[]);
 const fixed=dynamic&&previous?{...previous,records:previous.records.filter(p=>!oldDaily.has(key(p)))}:previous;
 const prior=dynamic?previous:fixed;
 const planningPrior=renewBeforeMs>0&&prior?.records?{...prior,records:prior.records.map(p=>({...p,models:Object.fromEntries(Object.entries(p.models??{}).filter(([model,row])=>now-(row?.v50FetchedAt??previous.modelFetchedAt?.[model]??previous.fetchedAt)<maxAge-renewBeforeMs))}))}:prior;
 const existing=mergeFresh([snapshot,planningPrior],now);
 const liveExisting=mergeFresh([snapshot,previous],now);
 const points=dynamic?compactTargets(events.flatMap(e=>coreIndependentGaps(existing,e,{now})),80):planOffshoreGaps(existing,shared,events,now);
 if(!points.length&&!dynamic)return {status:'no-gaps',points,providerCalls:0};
 const retained=mergeFresh(dynamic?[]:[fixed],now);
 const total=new Set([...retained.records.map(key),...points.map(([lat,lon])=>key({lat,lon}))]).size;
 if(total>80||points.some(([lat,lon])=>lat<15||lat>32||lon<110||lon>135))return {status:'blocked-point-budget',points,providerCalls:0};
 if(previous?.cooldownUntil>now||previous?.lastAttemptAt>now-21600000)return {status:'cooldown-or-not-due',points,providerCalls:0};
 const dailyKeys=[];
 const fixedRequests=points.map(p=>p.join(','));
 if(dynamic){
  // Protect the current primary event and the primary event at the next
  // permitted collection before spending the remaining budget on other corridors.
  // Evaluate true row expiry and event geometry separately at each time.
  const planned=points.map(([lat,lon])=>({lat,lon}));
  const append=targets=>{for(const [lat,lon] of targets){
   if(lat<15||lat>32||lon<110||lon>135)continue;
   const k=key({lat,lon});
   if(retained.records.some(p=>key(p)===k)||planned.some(p=>key(p)===k))continue;
   dailyKeys.push(k);points.push([lat,lon]);planned.push({lat,lon});
  }};
  const horizon=now+renewBeforeMs;
  const current=dailyPathCohorts(now),upcoming=dailyPathCohorts(horizon);
  const plan=(cache,batch,at)=>{
   if(points.length>=requestLimit||!batch.length)return;
   append(compactTargets(batch.flatMap(e=>coreIndependentGaps(cache,e,{now:at})).filter(g=>!planned.some(p=>distanceKm(p,g)<=25)),requestLimit-points.length));
  };
  const projected=mergeFresh([snapshot,previous],horizon);
  plan(liveExisting,current.primary,now);
  plan(projected,upcoming.primary,horizon);
  plan(liveExisting,current.following,now);
  plan(projected,upcoming.following,horizon);
  plan(existing,current.primary,now);
  plan(existing,current.following,now);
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
 const keep=dynamic?selectDailyRows(mergeFresh([snapshot,{fetchedAt:merged.fetchedAt,records:priority}],now),candidates,now,retentionLimit-priority.length,events):candidates.slice(0,80-priority.length);
 const supplemental={...fetched,...merged,records:priority.concat(keep)};
 if(dynamic)supplemental.dailyKeys=keep.map(key);
 // Publish only the actual validated model rows, before the expensive full
 // 74-point optical audit. A cancelled audit must not discard a paid collection.
 if(persistSupplement)await persistSupplement(supplemental);

 const combined=mergeFresh([snapshot,supplemental],now);
 const paths=events.map(event=>cachedSolarScreen(combined,event,{now}).tiers.core300);
 let daily;
 if(dynamic){
  const {primary:all,following,recent}=dailyPathCohorts(now);
  const audit=events=>({paths:events.length,withoutGaps:events.filter(event=>{const p=cachedSolarScreen(combined,event,{now}).tiers.core300;return p.independentCoverage===1&&Number.isFinite(p.transmission);}).length});
  const horizon=now+renewBeforeMs;
  const projected=mergeFresh([snapshot,supplemental],horizon);
  const future=dailyPathCohorts(horizon);
  const auditExpiry=events=>{
   const counts=events.map(e=>coreIndependentGaps(projected,e,{now:horizon}).length);
   return {paths:events.length,withoutGaps:counts.filter(n=>n===0).length,missingSamples:counts.reduce((a,b)=>a+b,0)};
  };
  const continuity={at:horizon,primaryEvent:future.primary[0]?.time,followingEvent:future.following[0]?.time,primary:auditExpiry(future.primary),following:auditExpiry(future.following)};
  continuity.status=[continuity.primary,continuity.following].every(p=>p.paths===74&&p.withoutGaps===74)?'projected-coverage-complete':'projected-coverage-risk';
  daily={firstEvent:all[0]?.time,requested:dailyKeys.length,...audit(all),following:audit(following),recent:audit(recent),continuity};
 }
 return {daily,status:paths.every(p=>p.independentCoverage===1&&Number.isFinite(p.transmission))&&(!daily||daily.paths===74&&daily.withoutGaps===74&&daily.following.paths===74&&daily.following.withoutGaps===74)?(daily&&daily.continuity.status!=='projected-coverage-complete'?'blocked-continuity-risk':'sample-coverage-pass'):'blocked-incomplete-coverage',points,supplemental,paths,providerCalls:supplemental.requests??0};
}


