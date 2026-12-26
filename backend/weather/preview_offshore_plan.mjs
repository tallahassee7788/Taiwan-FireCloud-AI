import {distanceKm,coreIndependentGaps} from './preview_path_lookup.mjs';
import {preferredModels} from './preview_model.mjs';
import {offshoreNativeSeed} from './preview_offshore_native_seed.mjs';

// Planning uses observed native grid geometry, including geometry of old rows,
// never their expired weather values. A new coordinate is only an estimate
// (25 km cluster); acceptance still uses actually fetched native grids (35 km).
const pointKey=p=>p.lat+','+p.lon;
const bounded=p=>p.lat>=15&&p.lat<=32&&p.lon>=110&&p.lon<=135;
const native=(record,row)=>row&&[row.latitude,row.longitude].every(Number.isFinite)&&
 Math.abs(row.latitude)<=90&&Math.abs(row.longitude)<=180&&
 (row.utc_offset_seconds===undefined||row.utc_offset_seconds===28800)&&
 distanceKm(record,{lat:row.latitude,lon:row.longitude})<=35
 ?{lat:row.latitude,lon:row.longitude}:null;
// A bounded geometry-only catalogue retains observations of the provider's
// native grids even when their weather rows expire. No forecast value or
// acquisition stamp is copied into the independent weather cache.
export function rememberNativeGrid(previous,fetched,now,limit=160){
 const grid=new Map();
 const remember=(record,model,row,at)=>{
  if(!bounded(record)||!Number.isFinite(at)||at>now)return;
  const loc=native(record,row);if(!loc)return;
  const k=pointKey(record),rec=grid.get(k)??{lat:record.lat,lon:record.lon,models:{}};
  if(at>=(rec.models[model]?.observedAt??-Infinity)){
   rec.models[model]={latitude:loc.lat,longitude:loc.lon,utc_offset_seconds:row.utc_offset_seconds,observedAt:at};
   grid.set(k,rec);
  }
 };
 for(const rec of previous?.nativeGridHints??[])for(const m of preferredModels){
  const row=rec.models?.[m];remember(rec,m,row,row?.observedAt);
 }
 for(const snap of [previous,fetched])for(const rec of snap?.records??[])for(const m of preferredModels){
  const row=rec.models?.[m];remember(rec,m,row,row?.v50FetchedAt??snap?.modelFetchedAt?.[m]??snap?.fetchedAt);
 }
 // Bootstrap once from actual historical provider geometry lost on expiry.
 // No row forecast, current acquisition timestamp, or acceptance is restored.
 if(!previous?.nativeGridHints)for(const rec of offshoreNativeSeed)for(const m of preferredModels){
  const row=rec.models?.[m];if(row?.observedAt<now)remember(rec,m,row,row.observedAt);
 }
 const newest=r=>Math.max(...Object.values(r.models).map(x=>x.observedAt));
 return [...grid.values()].sort((a,b)=>newest(b)-newest(a)).slice(0,limit);
}
const compare=(a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]||a[3]-b[3];
const add=(a,b)=>{a[0]+=b[0];a[1]+=b[1];a[2]+=b[2];a[3]+=b[3]};

// All real 74-point directions are planned in ONE common budget.
// rank 0: next solar event as of now; rank 1: next event at expiry;
// rank 2: actual following direction; rank 3: expiry following and legacy paths.
// Shares a candidate across all requirements rather than separately filling
// each direction. The bounded one-for-one improvement cannot worsen a higher
// rank. It is intentionally not a new provider call or an acceptance result.
export function planJointCore(groups,records,limit=80){
 const needs=new Map();
 for(const {cache,events,at,rank,weight=1} of groups){
  for(const e of events)for(const g of coreIndependentGaps(cache,e,{now:at})){
   const k=g.lat.toFixed(5)+','+g.lon.toFixed(5)+','+e.time;
   const n=needs.get(k)??{...g,weights:[0,0,0,0]};
   n.weights[rank]+=weight;needs.set(k,n);
  }
 }
 const gaps=[...needs.values()],choices=new Map();
 if(!gaps.length||limit<=0)return {points:[],plannedMissing:[0,0,0,0],known:0,estimated:0};
 // Requests already observed are especially valuable: their real provider
 // native coordinates are known, whereas decimal request centers can snap.
 // Reject wrong offsets and malformed geometry even at planning time.
 for(const rec of records??[]){
  if(!bounded(rec))continue;
  const locs=preferredModels.map(m=>native(rec,rec.models?.[m])).filter(Boolean);
  if(!locs.length)continue;
  const k=pointKey(rec),c=choices.get(k)??{lat:rec.lat,lon:rec.lon,locs:[],known:true};
  for(const loc of locs)if(!c.locs.some(p=>pointKey(p)===pointKey(loc)))c.locs.push(loc);
  choices.set(k,c);
 }
 for(const p of gaps)for(const dy of [-.1,0,.1])for(const dx of [-.1,0,.1]){
  const c={lat:Math.round((p.lat+dy)*10)/10,lon:Math.round((p.lon+dx)*10)/10};
  if(bounded(c)&&!choices.has(pointKey(c)))choices.set(pointKey(c),{...c,locs:[c],known:false});
 }
 const candidates=[...choices.values()].map(c=>{
  const radius=c.known?35:25,covers=[];
  for(let i=0;i<gaps.length;i++){
   const g=gaps[i];
   if(c.locs.some(p=>Math.abs(g.lat-p.lat)<=radius/110+.02&&Math.abs(g.lon-p.lon)<=radius/92+.02&&distanceKm(g,p)<=radius))covers.push(i);
  }
  return {...c,covers};
 }).filter(c=>c.covers.length);
 // Prefer reproducible native grids whenever all missing samples can be
 // reached by them. Explore a new request only for genuinely untiled areas.
 // This avoids trading verified geometry for an optimistic decimal center.
 const reachable=new Uint8Array(gaps.length);
 for(const c of candidates)if(c.known)for(const i of c.covers)reachable[i]=1;
 const options=candidates.filter(c=>c.known||c.covers.some(i=>!reachable[i]));
 const counts=new Uint16Array(gaps.length),selected=new Set();
 const gain=c=>{const sum=[0,0,0,0];for(const i of c.covers)if(!counts[i])add(sum,gaps[i].weights);return sum;};
 const include=c=>{selected.add(c);for(const i of c.covers)counts[i]++;};
 const drop=c=>{selected.delete(c);for(const i of c.covers)counts[i]--;};
 while(selected.size<limit){
  let best=null,score=[0,0,0,0];
  for(const c of options){
   if(selected.has(c))continue;
   const s=gain(c),cmp=compare(s,score);
   if(cmp>0||cmp===0&&best&&!best.known&&c.known){best=c;score=s;}
  }
  if(!best||!score.some(Boolean))break;
  include(best);
 }
 // Repair early greedy choices where one different coordinate covers more of
 // the joint cohorts. Bound work; this does not run an unbounded solver.
 for(let pass=0;pass<4;pass++){
  let replace=null,improvement=[0,0,0,0];
  for(const old of [...selected]){
   const lost=[0,0,0,0];
   for(const i of old.covers)if(counts[i]===1)add(lost,gaps[i].weights);
   drop(old);
   for(const c of options){
    if(c===old||selected.has(c))continue;
    const g=gain(c),delta=g.map((v,i)=>v-lost[i]);
    if(compare(delta,improvement)>0){replace=[old,c];improvement=delta;}
   }
   include(old);
  }
  if(!replace)break;
  drop(replace[0]);include(replace[1]);
 }
 const missing=[0,0,0,0];for(let i=0;i<gaps.length;i++)if(!counts[i])add(missing,gaps[i].weights);
 const points=[...selected].map(c=>[c.lat,c.lon]);
 return {points,plannedMissing:missing,known:[...selected].filter(c=>c.known).length,estimated:[...selected].filter(c=>!c.known).length};
}
