// Publication metadata is checked only within the existing protected refresh path.
// Docs: https://open-meteo.com/en/docs/model-updates (metadata is not forecast quota).
// Taiwan is outside HRRR; GFS seamless uses GFS 0.13° plus the 0.25° supplement.
// Metadata is an availability signal, not an assertion of the exact stitched run returned.
export const MODEL_DOMAINS={ecmwf_ifs:['ecmwf_ifs'],gfs_seamless:['ncep_gfs013','ncep_gfs025']};
const H=3600000,SETTLE=600000;
export const PREVIEW_RESERVED_LIMIT=3000; // matches dedicated D1 CHECK; never expand the existing safety ceiling.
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
