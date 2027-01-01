// Publication metadata is checked only within the existing protected refresh path.
// Docs: https://open-meteo.com/en/docs/model-updates (metadata is not forecast quota).
// Taiwan is outside HRRR; GFS seamless uses GFS 0.13° plus the 0.25° supplement.
// Metadata is an availability signal, not an assertion of the exact stitched run returned.
export const MODEL_DOMAINS={ecmwf_ifs:['ecmwf_ifs'],gfs_seamless:['ncep_gfs013','ncep_gfs025']};
const H=3600000,SETTLE=600000;
export const PREVIEW_RESERVED_LIMIT=3000; // matches dedicated D1 CHECK; never expand the existing safety ceiling.
// Keep funds for every remaining legal 6h renewal before UTC quota rollover.
// Missing/invalid attempt evidence means reserve the worst-case number of slots.
export function remainingRenewalSlots(now,lastAttemptAt=null){
 if(!Number.isFinite(now)||now<0)throw Error('Invalid budget clock');
 const day=86400000,interval=6*H;
 const end=(Math.floor(now/day)+1)*day;
 const earliest=Number.isFinite(lastAttemptAt)&&lastAttemptAt>0&&lastAttemptAt<=now?Math.max(now,lastAttemptAt+interval):now;
 return Math.max(0,Math.ceil((end-earliest)/interval));
}
export function allocateCoreBudget({now,used,pointCount,models,lastOffshoreAttempt=null,lastEcmwfFetched=null,scheduled=true}){
 if(!Number.isSafeInteger(used)||used<0||used>PREVIEW_RESERVED_LIMIT||!Number.isSafeInteger(pointCount)||pointCount<1||pointCount>80||!Array.isArray(models)||!models.length||new Set(models).size!==models.length||models.some(m=>!Object.hasOwn(MODEL_DOMAINS,m)))throw Error('Invalid budget allocation');
 const unit=pointCount*2;
 const offshoreHold=scheduled?320*remainingRenewalSlots(now,lastOffshoreAttempt):0;
 // An auxiliary-only update must not consume the upcoming ordinary dual-model
 // cycle's funds. Use the prior successful ECMWF timestamp, never a failed attempt.
 // This is a conservative budget hold, not a new schedule or freshness assumption.
 const coreHold=scheduled&&models.length===1&&models[0]==='gfs_seamless'?320*remainingRenewalSlots(now,lastEcmwfFetched):0;
 const ceiling=PREVIEW_RESERVED_LIMIT-offshoreHold-coreHold;
 const allowed=['ecmwf_ifs','gfs_seamless'].filter(m=>models.includes(m)).slice(0,Math.max(0,Math.floor((ceiling-used)/unit)));
 return {models:allowed,reserve:allowed.length*unit,offshoreHold,coreHold,ceiling,status:allowed.length===models.length?'pass':allowed.length?'partial-core-budget':coreHold?'quota-core-protected':'quota-offshore-protected'};
}
const epoch=x=>Number.isSafeInteger(x)&&x>0&&x<100000000000?x*1000:null;
export function normalizePublication(raw,now){
 const init=epoch(raw?.last_run_initialisation_time),available=epoch(raw?.last_run_availability_time),modified=epoch(raw?.last_run_modification_time);
 if(!Number.isFinite(now)||init===null||available===null||available<init||available>now||now-init>48*H||modified!==null&&(modified<init||modified>now))return null;
 return {init,available,modified};
}
export function planModelRefresh(previous,domains,now){
 const publications={},decisions={},models=[];
 for(const [model,keys] of Object.entries(MODEL_DOMAINS)){
  const rows=keys.map(k=>domains?.[k]);
  if(rows.some(r=>!r||!Number.isFinite(r.init)||!Number.isFinite(r.available)||r.init>r.available||r.available>now||now-r.init>48*H)){decisions[model]='metadata-unavailable';continue;}
  if(rows.some(r=>now-r.available<SETTLE)){decisions[model]='publication-settling';continue;}
  const attempted=previous?.modelRunAttempts?.[model];
  const known=keys.every(k=>Number.isFinite(attempted?.[k]?.init));
  if(known&&keys.some((k,i)=>rows[i].init<attempted[k].init)){decisions[model]='metadata-regressed';continue;}
  // Legacy caches have no model fingerprint. Require independently observed publication
  // since their acquisition time before the first data request; never infer a new run from age alone.
  const perModel=Math.max(previous?.modelFetchedAt?.[model]??0,previous?.modelAttemptAt?.[model]??0);
  const barrier=Number.isFinite(perModel)&&perModel>0?perModel:Math.max(Number.isFinite(previous?.fetchedAt)?previous.fetchedAt:0,Number.isFinite(previous?.lastAttemptAt)?previous.lastAttemptAt:0);
  const advanced=known?keys.some((k,i)=>rows[i].init>attempted[k].init):rows.some(r=>r.available>barrier);
  if(!advanced){decisions[model]='unchanged';continue;}
  publications[model]=Object.fromEntries(keys.map((k,i)=>[k,rows[i]]));
  decisions[model]='new-settled-run';models.push(model);
 }
 return {status:models.length?'new-model-update':'no-eligible-model-update',models,publications,decisions};
}
export async function fetchModelPublications({now=Date.now(),fetcher=fetch}={}){
 const domains={},status={};let cooldownUntil=0;
 for(const key of [...new Set(Object.values(MODEL_DOMAINS).flat())]){
  try{
   const r=await fetcher('https://api.open-meteo.com/data/'+key+'/static/meta.json',{signal:AbortSignal.timeout(10000),cache:'no-store'});
   if(r.status===429){
    const raw=r.headers?.get?.('Retry-After'),delay=raw&&/^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:NaN;
    cooldownUntil=now+(Number.isFinite(delay)&&delay>0?Math.max(60000,delay):86400000);
    status[key]='rate-limited';break;
   }
   if(!r.ok){status[key]='http-'+r.status;continue;}
   const raw=await r.text();if(raw.length>32000){status[key]='oversize';continue;}
   const parsed=normalizePublication(JSON.parse(raw),now);
   if(parsed){domains[key]=parsed;status[key]='verified-metadata';}else status[key]='invalid-metadata';
  }catch{status[key]='unavailable';}
 }
 return {domains,status,cooldownUntil};
}

