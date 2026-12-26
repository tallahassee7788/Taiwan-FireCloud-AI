import {cachedSolarScreen,coreIndependentGaps,independentPathGaps,distanceKm} from './preview_path_lookup.mjs';
import {collectPreview} from './preview_cache.mjs';
import {planJointCore,rememberNativeGrid} from './preview_offshore_plan.mjs';
import {dailyPathCohorts,compactTargets} from './preview_daily_paths.mjs';
import {preferredModels,filterModelRowsAtAge,selectForecastAt} from './preview_model.mjs';

const maxAge=43200000;
const requestLimit=80,retentionLimit=160;
// Test one second beyond the legal renewal boundary; an exactly 12-hour
// row can disappear before the next cron snapshot is actually published.
const expiryMargin=1000;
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
 // A collection starts a six-hour cooldown. Plan through the expiry boundary.
 if(dynamic){
  renewBeforeMs=Math.max(renewBeforeMs,6*3600000);
  // The recurring Worker must not spend planning CPU during cooldown.
  if(previous?.cooldownUntil>now||previous?.lastAttemptAt>now-21600000)return {status:'cooldown-or-not-due',points:[],providerCalls:0};
 }
 const oldDaily=new Set(previous?.dailyKeys??[]);
 const fixed=dynamic&&previous?{...previous,records:previous.records.filter(p=>!oldDaily.has(key(p)))}:previous;
 const prior=dynamic?previous:fixed;
 const planningPrior=renewBeforeMs>0&&prior?.records?{...prior,records:prior.records.map(p=>({...p,models:Object.fromEntries(Object.entries(p.models??{}).filter(([model,row])=>now-(row?.v50FetchedAt??previous.modelFetchedAt?.[model]??previous.fetchedAt)<maxAge-renewBeforeMs))}))}:prior;
 const existing=mergeFresh([snapshot,planningPrior],now);
 const liveExisting=mergeFresh([snapshot,previous],now);
 const points=dynamic?[]:planOffshoreGaps(existing,shared,events,now);
 if(!points.length&&!dynamic)return {status:'no-gaps',points,providerCalls:0};
 const retained=mergeFresh(dynamic?[]:[fixed],now);
 const total=new Set([...retained.records.map(key),...points.map(([lat,lon])=>key({lat,lon}))]).size;
 if(total>80||points.some(([lat,lon])=>lat<15||lat>32||lon<110||lon>135))return {status:'blocked-point-budget',points,providerCalls:0};
 if(previous?.cooldownUntil>now||previous?.lastAttemptAt>now-21600000)return {status:'cooldown-or-not-due',points,providerCalls:0};
 const dailyKeys=[];
 const requestedByTier={core300:points.length,auxiliary500:0,extended800:0};
 const fixedRequests=points.map(p=>p.join(','));
 let corePlan=null;
 if(dynamic){
  // Protect the current primary event and the primary event at the next
  // permitted collection before spending the remaining budget on other corridors.
  // Evaluate true row expiry and event geometry separately at each time.
  const planned=points.map(([lat,lon])=>({lat,lon}));
  const append=targets=>{for(const [lat,lon] of targets){
   if(points.length>=requestLimit)break;
   if(lat<15||lat>32||lon<110||lon>135)continue;
   const k=key({lat,lon});
   if(retained.records.some(p=>key(p)===k)||planned.some(p=>key(p)===k))continue;
   dailyKeys.push(k);points.push([lat,lon]);planned.push({lat,lon});
  }};
  const horizon=now+renewBeforeMs+expiryMargin;
  const current=dailyPathCohorts(now),upcoming=dailyPathCohorts(horizon);
  const projected=mergeFresh([snapshot,previous],horizon);
  // Protect the actual expiry boundary; all directions compete within one
  // candidate set instead of repeatedly renewing one corridor first.
  const groups=[
   {cache:liveExisting,events:current.primary,at:now,rank:0},
   {cache:projected,events:upcoming.primary,at:horizon,rank:1},
   {cache:liveExisting,events:current.following,at:now,rank:2},
   {cache:projected,events:upcoming.following,at:horizon,rank:3,weight:2},
   {cache:liveExisting,events,at:now,rank:3,weight:8}
  ];
  corePlan=planJointCore(groups,rememberNativeGrid(previous,null,now,retentionLimit),requestLimit);
  append(corePlan.points);
  requestedByTier.core300=points.length;
  // One shared acquisition budget: never displace an existing 300 km target.
  // Only spare slots serve the longer segments, including the expiry horizon.
  // Cluster the union of both real solar directions rather than issuing separate requests.
  if(points.length<requestLimit&&!corePlan.plannedMissing.some(Boolean)){
   const groups=[[liveExisting,current.primary,now],[projected,upcoming.primary,horizon],[liveExisting,current.following,now],[projected,upcoming.following,horizon]];
   const extensionGaps=groups.flatMap(([cache,batch,at])=>batch.flatMap(e=>independentPathGaps(cache,e,{now:at,pathKm:800}).filter(g=>g.distanceM>300000&&g.lat>=15&&g.lat<=32&&g.lon>=110&&g.lon<=135)));
   for(const [name,low,high] of [['auxiliary500',300000,500000],['extended800',500000,800000]]){
    if(points.length>=requestLimit)break;
    const before=points.length;
    const gaps=[...new Map(extensionGaps.filter(g=>g.distanceM>low&&g.distanceM<=high&&!planned.some(p=>distanceKm(p,g)<=25)).map(g=>[g.lat.toFixed(4)+','+g.lon.toFixed(4),g])).values()];
    // Reserve a quarter of spare capacity for the 500–800 km extension;
    // unused nearer slots automatically flow to 800 km. A single spare slot favors 500 km.
    const spare=requestLimit-before;
    const slots=name==='auxiliary500'&&spare>=2&&extensionGaps.some(g=>g.distanceM>500000&&!planned.some(p=>distanceKm(p,g)<=25))?spare-Math.max(1,Math.floor(spare/4)):spare;
    append(compactTargets(gaps,slots));
    requestedByTier[name]=points.length-before;
   }
  }
 }
 if(!points.length)return {status:'no-gaps',points,providerCalls:0};
 if(typeof reserve!=='function'||!await reserve(points.length*4))return {status:'blocked-quota',points,requestedByTier,providerCalls:0};
 // A rotating grid changes shape. Comparing whole batches can discard every
 // new point when one overlapping row is shorter. Enforce both cooldowns
 // above, then merge successful rows individually with the original stamps.
 const guard=dynamic&&previous?{lastAttemptAt:previous.lastAttemptAt,cooldownUntil:previous.cooldownUntil}:previous;
 const fetched=await collectPreview(points,{now,previous:guard,fetcher});
 // Keep overlapping fresh groups on disk as well as in the verification call.
 // Row acquisition times keep old data from inheriting the newest batch time.
 const merged=mergeFresh([previous,fetched],now);
 const fixedIds=new Set([...retained.records.map(key),...fixedRequests]);
 // Protect actually acquired rows before retaining older coverage. A row
 // whose request failed is not promoted merely because it was requested.
 if(dynamic)for(const p of merged.records)if(Object.values(p.models).some(r=>r.v50FetchedAt===now))fixedIds.add(key(p));
 const priority=merged.records.filter(p=>fixedIds.has(key(p)));
 const candidates=merged.records.filter(p=>!fixedIds.has(key(p)));
 const keep=dynamic?selectDailyRows(mergeFresh([snapshot,{fetchedAt:merged.fetchedAt,records:priority}],now),candidates,now,retentionLimit-priority.length,events):candidates.slice(0,80-priority.length);
 const supplemental={...fetched,...merged,records:priority.concat(keep)};
 if(dynamic){supplemental.dailyKeys=supplemental.records.map(key);supplemental.requestedByTier=requestedByTier; supplemental.corePlanning={known:corePlan.known,estimated:corePlan.estimated,weightedRemaining:corePlan.plannedMissing};supplemental.nativeGridHints=rememberNativeGrid(previous,fetched,now,retentionLimit);}
 // Publish only the actual validated model rows, before the expensive full
 // 74-point optical audit. A cancelled audit must not discard a paid collection.
 if(persistSupplement)await persistSupplement(supplemental);

 const combined=mergeFresh([snapshot,supplemental],now);
 const paths=events.map(event=>cachedSolarScreen(combined,event,{now}).tiers.core300);
 let daily;
 if(dynamic){
  const {primary:all,following,recent}=dailyPathCohorts(now);
  const audit=events=>{
   const screens=events.map(event=>cachedSolarScreen(combined,event,{now}));
   const tiers=Object.fromEntries([['core300',300000],['auxiliary500',500000],['extended800',800000]].map(([name,limit])=>[name,{
    paths:events.length,
    withoutGaps:screens.filter(p=>p.tiers[name].independentCoverage===1&&Number.isFinite(p.tiers[name].transmission)).length,
    coverage:events.length?screens.reduce((sum,p)=>sum+p.tiers[name].independentCoverage,0)/events.length:null,
    missingSamples:screens.reduce((sum,p)=>sum+p.missing.filter(g=>g.distanceM<=limit).length,0)
   }]));
   return {paths:events.length,withoutGaps:tiers.core300.withoutGaps,tiers};
  };
  const horizon=now+renewBeforeMs+expiryMargin;
  const projected=mergeFresh([snapshot,supplemental],horizon);
  const future=dailyPathCohorts(horizon);
  const auditExpiry=events=>{
   const gaps=events.map(e=>independentPathGaps(projected,e,{now:horizon,pathKm:800}));
   const tiers=Object.fromEntries([['core300',300000],['auxiliary500',500000],['extended800',800000]].map(([name,limit])=>{
    const counts=gaps.map(row=>row.filter(p=>p.distanceM<=limit).length);
    return [name,{paths:events.length,withoutGaps:counts.filter(n=>n===0).length,missingSamples:counts.reduce((a,b)=>a+b,0)}];
   }));
   return {...tiers.core300,tiers};
  };
  const continuity={at:horizon,nextAllowedAt:now+renewBeforeMs,primaryEvent:future.primary[0]?.time,followingEvent:future.following[0]?.time,primary:auditExpiry(future.primary),following:auditExpiry(future.following)};
  continuity.status=[continuity.primary,continuity.following].every(p=>p.paths===74&&p.withoutGaps===74)?'projected-coverage-complete':'projected-coverage-risk';
  daily={firstEvent:all[0]?.time,requested:dailyKeys.length,requestedByTier,corePlanning:supplemental.corePlanning,...audit(all),following:audit(following),recent:audit(recent),continuity};
 }
 return {daily,status:paths.every(p=>p.independentCoverage===1&&Number.isFinite(p.transmission))&&(!daily||daily.paths===74&&daily.withoutGaps===74&&daily.following.paths===74&&daily.following.withoutGaps===74)?(daily&&daily.continuity.status!=='projected-coverage-complete'?'blocked-continuity-risk':'sample-coverage-pass'):'blocked-incomplete-coverage',points,supplemental,paths,providerCalls:supplemental.requests??0};
}



