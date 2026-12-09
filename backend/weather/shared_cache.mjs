import fs from 'node:fs';
import {retentionPreview} from './retention.mjs';
import {capacitySnapshot} from './capacity.mjs';
const dir='frontend/weather';fs.mkdirSync(dir,{recursive:true});
const app=fs.readFileSync('frontend/app.js','utf8');
const start=app.indexOf('const points=[];'),end=app.indexOf('function azimuth',start);
if(start<0||end<0)throw Error('Grid definition missing');
const points=new Function(app.slice(start,end)+';return points;')();
const fields=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','precipitation','relative_humidity_2m','weather_code','temperature_2m','wind_speed_10m','precipitation_probability'];
const {CLOUDFLARE_API_TOKEN:token,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_D1_DATABASE_ID:db}=process.env;
if(!token||!account||!db)throw Error('D1 configuration missing');
async function query(sql,params=[]){
 const r=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+db+'/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('D1 HTTP '+r.status);
 const j=await r.json();if(!j.success||!j.result?.every(x=>x.success))throw Error('D1 query failed');return j.result[0].results;
}
await query('CREATE TABLE IF NOT EXISTS forecast_archive_manifest (fetched INTEGER PRIMARY KEY, chunks INTEGER NOT NULL, bytes INTEGER NOT NULL, point_count INTEGER NOT NULL, sha256 TEXT NOT NULL)');
await query('CREATE TABLE IF NOT EXISTS forecast_archive_chunks (fetched INTEGER NOT NULL, part INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(fetched,part))');
const now=Date.now(),iso=new Date(now).toISOString();
const rows=await query("SELECT location_id,latitude,longitude,observed_at,payload_json FROM weather_snapshots WHERE provider='CWA' AND dataset_id='O-A0001-001' AND julianday(observed_at)>=julianday(?) ORDER BY julianday(observed_at) DESC LIMIT 2400",[new Date(now-6*3600000).toISOString().replace('.000Z','+00:00').replace(/\.\d{3}Z$/,'+00:00')]);
const stations=new Map();for(const r of rows){if(!stations.has(r.location_id)&&Number.isFinite(r.latitude)&&Number.isFinite(r.longitude)&&now-Date.parse(r.observed_at)<=6*3600000&&Date.parse(r.observed_at)<=now+600000){const p=JSON.parse(r.payload_json);stations.set(r.location_id,{id:r.location_id,lat:r.latitude,lon:r.longitude,observed_at:r.observed_at,name:p.name,temperature_c:p.temperature_c,humidity_pct:p.humidity_pct,wind_speed_mps:p.wind_speed_mps});}}
// CWA publication is owned by the verified ingestion workflow; never overwrite it here.
await query('CREATE TABLE IF NOT EXISTS shared_forecast_cache (slot INTEGER PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)');
// One-time real D1 roundtrip test, independent of Open-Meteo cooldown.
const probeVersion='v1.3.2';
const probeState=await query('SELECT value FROM app_config WHERE key=?',['forecast-cache-probe']);
if(probeState[0]?.value!==probeVersion){
 const sample=JSON.stringify({test:'synthetic-only',values:Array.from({length:25000},(_,i)=>i%997)});
 const parts=sample.match(/[\s\S]{1,40000}/g);
 try{
  for(let i=0;i<parts.length;i++)await query('INSERT INTO shared_forecast_cache(slot,payload,updated_at) VALUES(?,?,?) ON CONFLICT(slot) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at',[-1-i,parts[i],iso]);
  const result=await query('SELECT payload FROM shared_forecast_cache WHERE slot<0 ORDER BY slot DESC');
  if(result.map(x=>x.payload).join('')!==sample)throw Error('D1 synthetic chunk reconstruction failed');
  console.log('D1 synthetic chunk roundtrip verified:',parts.length,'chunks');
 }finally{await query('DELETE FROM shared_forecast_cache WHERE slot<0');}
 await query('INSERT INTO app_config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at',['forecast-cache-probe',probeVersion,iso]);
}
console.log('CWA fallback stations:',stations.size);
const state=await query('SELECT value FROM app_config WHERE key=?',['forecast-cache-attempt']);
const last=Number(state[0]?.value)||0;
function publishCooldown(at){fs.writeFileSync(dir+'/forecast-status.json',JSON.stringify({next_eligible_at:at?new Date(at+21600000).toISOString():null,updated_at:new Date().toISOString()}));}
publishCooldown(last);
// Recover verified active D1 snapshot before cooldown or quota exits.
function validSnapshot(j){return j&&JSON.stringify(j.points)===JSON.stringify(points)&&Array.isArray(j.data)&&j.data.length===points.length&&Number.isFinite(j.fetched)&&j.fetched<=Date.now()+600000&&Date.now()-j.fetched<86400000&&j.data.every(x=>Array.isArray(x.hourly?.time)&&x.hourly.time.length&&fields.every(f=>Array.isArray(x.hourly[f])&&x.hourly[f].length===x.hourly.time.length)&&Array.isArray(x.daily?.sunrise)&&Array.isArray(x.daily?.sunset));}
function readSnapshot(name){try{const p=fs.readFileSync(dir+'/'+name,'utf8');return validSnapshot(JSON.parse(p))?p:null;}catch{return null;}}
function publishSnapshot(payload){
 const j=JSON.parse(payload);if(!validSnapshot(j)||Buffer.byteLength(payload)>12000000)throw Error('Invalid publication snapshot');
 const old=readSnapshot('forecast.json');
 if(old&&JSON.parse(old).fetched>=j.fetched)return;
 if(old){fs.writeFileSync(dir+'/forecast-previous.json.tmp',old);fs.renameSync(dir+'/forecast-previous.json.tmp',dir+'/forecast-previous.json');}
 fs.writeFileSync(dir+'/forecast.json.tmp',payload);fs.renameSync(dir+'/forecast.json.tmp',dir+'/forecast.json');
}
try{
 const active=await query('SELECT payload FROM shared_forecast_cache WHERE slot=0');
 if(active.length){const m=JSON.parse(active[0].payload);if([1,2].includes(m.bank)&&Number.isInteger(m.chunks)&&m.chunks>0&&m.chunks<=300){
 const rows=await query('SELECT slot,payload FROM shared_forecast_cache WHERE slot>=? AND slot<? ORDER BY slot',[m.bank*1000,m.bank*1000+m.chunks]);
 if(rows.length===m.chunks&&rows.every((r,i)=>r.slot===m.bank*1000+i)){const p=rows.map(r=>r.payload).join('');if(JSON.parse(p).fetched===m.fetched&&validSnapshot(JSON.parse(p)))publishSnapshot(p);}
 }}
}catch(e){console.log('D1 recovery unavailable:',e.message);}
const quotaDay=new Date(now).toISOString().slice(0,10);
const quotaKey='openmeteo-estimated:'+quotaDay;
const quotaLimit=8000;
const comparisonPoints=points.slice(0,localCountForComparison());
function localCountForComparison(){return new Function(app.slice(start,end)+';return localCount;')();}
const comparisonFields=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','relative_humidity_2m','temperature_2m','precipitation'];
const comparisonCost=2*comparisonPoints.length*2;
// Pace weighted requests below the free per-minute limit, even across model boundaries.
let nextRequest=0;
async function pacedForecast(q,cost){const wait=Math.max(0,nextRequest-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));nextRequest=Date.now()+Math.ceil(cost*60000/450);return fetch('https://api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(25000)});}
// Honor Retry-After consistently for both primary and comparison requests.
async function recordRateLimit(response){
 const at=Date.now(),h=response.headers.get('Retry-After');
 const delay=h&&/^\d+$/.test(h)?Number(h)*1000:Date.parse(h||'')-at;
 const extra=Math.max(0,Math.min(86400000,Number.isFinite(delay)?delay-21600000:0));
 const attempt=at+extra;
 await query("UPDATE app_config SET value=? WHERE key=?",[String(attempt),'forecast-cache-attempt']);
 publishCooldown(attempt);
}
const estimatedCost=Math.ceil(points.length*Math.max(1,(fields.length+2)/10)*Math.max(1,6/14));
const quotaRows=await query('SELECT value FROM app_config WHERE key=?',[quotaKey]);
const used=Number(quotaRows[0]?.value||0);
const info=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+db,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
if(!info.ok)throw Error('Storage check HTTP '+info.status);
let dbBytes=(await info.json()).result?.file_size;
let archive= (await query('SELECT COUNT(*) AS snapshots,COALESCE(SUM(bytes),0) AS bytes,MIN(fetched) AS earliest,MAX(fetched) AS latest FROM forecast_archive_manifest'))[0];
let retention;try{retention=await retentionPreview(query,now,dbBytes,archive.bytes);}catch(e){retention={mode:'preview_only',deletion_enabled:false,blocked:true,reason:'preview_failed'};console.log('Retention preview unavailable:',e.message);}
let capacity;try{capacity=await capacitySnapshot(query,now,dbBytes,archive.bytes);}catch(e){capacity={error:'measurement_unavailable'};console.log('Capacity measurement unavailable:',e.message);}
function publishQuota(estimatedUsed,reason){fs.writeFileSync(dir+'/quota-status.json',JSON.stringify({updated_at:new Date().toISOString(),utc_day:quotaDay,estimated_openmeteo_units:estimatedUsed,estimated_daily_budget:quotaLimit,estimated_next_refresh_units:estimatedCost,database_bytes:Number.isFinite(dbBytes)?dbBytes:null,database_guard_bytes:350000000,archive,archive_guard_bytes:100000000,retention,capacity,reason}));}
publishQuota(used,'checked');
if(!Number.isFinite(dbBytes)||dbBytes<0||dbBytes+24000000>350000000){publishQuota(used,'storage_guard');console.log('Forecast storage guard: skipped');process.exit(0);}
if(!Number.isFinite(used)||used<0||used+estimatedCost>quotaLimit){publishQuota(used,'daily_budget_guard');console.log('Estimated API budget guard: skipped');process.exit(0);}

if(now-last<6*3600000){console.log('Forecast cooldown active; next eligible:',new Date(last+6*3600000).toISOString());if(!fs.existsSync(dir+'/forecast.json'))console.log('No published forecast yet; CWA observation fallback only');process.exit(0);}
await query("INSERT INTO app_config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",['forecast-cache-attempt',String(now),iso]);
publishCooldown(now);
await query("INSERT INTO app_config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",[quotaKey,String(used+estimatedCost),iso]);
publishQuota(used+estimatedCost,'reserved');
try{
 const out=[];
 for(let i=0;i<points.length;i+=20){
  const p=points.slice(i,i+20),q=new URLSearchParams({latitude:p.map(x=>x[0]).join(','),longitude:p.map(x=>x[1]).join(','),hourly:fields.join(','),daily:'sunrise,sunset',timezone:'Asia/Taipei',forecast_days:'4',past_days:'2'});
  const r=await pacedForecast(q,p.length*1.2);
  if(r.status===429){await recordRateLimit(r);throw Error('Open-Meteo HTTP 429');}
  if(!r.ok)throw Error('Open-Meteo HTTP '+r.status);
  const j=await r.json(),a=Array.isArray(j)?j:[j];if(a.length!==p.length||a.some(x=>!Array.isArray(x.hourly?.time)||!x.hourly.time.length||!fields.every(f=>Array.isArray(x.hourly[f])&&x.hourly[f].length===x.hourly.time.length)||!Array.isArray(x.daily?.sunrise)||!Array.isArray(x.daily?.sunset)))throw Error('Forecast schema mismatch');out.push(...a);
 }
 const snapshot={points,data:out,fetched:Date.now(),past_days:2,forecast_days:4};
 const payload=JSON.stringify(snapshot);
 if(Buffer.byteLength(payload)>12000000)throw Error('Snapshot exceeds total safety limit');
 // Alternate two bounded banks; publish manifest only after all chunks verify.
 const active=await query('SELECT payload FROM shared_forecast_cache WHERE slot=0');
 const bank=active.length&&JSON.parse(active[0].payload).bank===1?2:1;
 const chunks=payload.match(/[\s\S]{1,40000}/g);
 if(chunks.length>=1000)throw Error('Too many cache chunks');
 for(let i=0;i<chunks.length;i++){
  const slot=bank*1000+i;
  await query('INSERT INTO shared_forecast_cache(slot,payload,updated_at) VALUES(?,?,?) ON CONFLICT(slot) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at',[slot,chunks[i],iso]);
  const check=await query('SELECT payload FROM shared_forecast_cache WHERE slot=?',[slot]);
  if(check[0]?.payload!==chunks[i])throw Error('D1 chunk readback mismatch');
 }
 await query('INSERT INTO shared_forecast_cache(slot,payload,updated_at) VALUES(0,?,?) ON CONFLICT(slot) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at',[JSON.stringify({bank,chunks:chunks.length,fetched:snapshot.fetched}),iso]);
 publishSnapshot(payload);
 // Archive only genuine forecasts, never CWA observations or synthetic probes.
 try {
  const {createHash}=await import('node:crypto');
  const bytes=Buffer.byteLength(payload),hash=createHash('sha256').update(payload).digest('hex');
  const info=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+db,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
  if(!info.ok)throw Error('Archive storage check HTTP '+info.status);
  const size=(await info.json()).result?.file_size;
  const usage=await query('SELECT COALESCE(SUM(bytes),0) AS n FROM forecast_archive_manifest');
  if(!Number.isFinite(size)||size+bytes*2>350000000||usage[0].n+bytes>100000000){
   console.log('Archive storage guard: skipped');
  }else{
   const existing=await query('SELECT sha256 FROM forecast_archive_manifest WHERE fetched=?',[snapshot.fetched]);
   if(existing.length&&existing[0].sha256!==hash)throw Error('Archive timestamp collision');
   if(!existing.length){
    try{
     for(let i=0;i<chunks.length;i++){
      await query('INSERT INTO forecast_archive_chunks(fetched,part,payload) VALUES(?,?,?) ON CONFLICT(fetched,part) DO UPDATE SET payload=excluded.payload',[snapshot.fetched,i,chunks[i]]);
      const check=await query('SELECT payload FROM forecast_archive_chunks WHERE fetched=? AND part=?',[snapshot.fetched,i]);
      if(check[0]?.payload!==chunks[i])throw Error('Archive readback mismatch');
     }
     await query('INSERT INTO forecast_archive_manifest(fetched,chunks,bytes,point_count,sha256) VALUES(?,?,?,?,?)',[snapshot.fetched,chunks.length,bytes,out.length,hash]);
    }catch(e){await query('DELETE FROM forecast_archive_chunks WHERE fetched=?',[snapshot.fetched]);throw e;}
   }
   archive=(await query('SELECT COUNT(*) AS snapshots,COALESCE(SUM(bytes),0) AS bytes,MIN(fetched) AS earliest,MAX(fetched) AS latest FROM forecast_archive_manifest'))[0];
   const latestInfo=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+db,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});if(latestInfo.ok)dbBytes=(await latestInfo.json()).result?.file_size;
   publishQuota(used+estimatedCost,'archive_verified');
   console.log('Historical forecast archive verified:',snapshot.fetched,chunks.length,'chunks',bytes,'bytes');
  }
 }catch(e){console.log('Historical forecast archive failed:',e.message);process.exitCode=2;}
console.log('Forecast cached and verified:',out.length,'points');
 // Optional independent models, within the same reserved daily budget. Never alter official snapshot.
 if(used+estimatedCost+comparisonCost<=quotaLimit){
  await query("UPDATE app_config SET value=? WHERE key=?",[String(used+estimatedCost+comparisonCost),quotaKey]);
  publishQuota(used+estimatedCost+comparisonCost,'comparison_reserved');
  let models={};try{const previous=JSON.parse(fs.readFileSync(dir+'/comparison.json','utf8'));if(JSON.stringify(previous.points)===JSON.stringify(comparisonPoints))for(const [k,v] of Object.entries(previous.models||{}))if(['gfs_seamless','ecmwf_ifs025'].includes(k)&&Number.isFinite(v.fetched)&&now-v.fetched<86400000&&v.records?.length===comparisonPoints.length)models[k]=v;}catch{}
  const modelStatus={};
  function publishComparison(){
   const comparison=JSON.stringify({version:'V4.9.4',points:comparisonPoints,models,experimental:true});
   if(Buffer.byteLength(comparison)>3000000)throw Error('Comparison snapshot size limit');
   fs.writeFileSync(dir+'/comparison.json.tmp',comparison);fs.renameSync(dir+'/comparison.json.tmp',dir+'/comparison.json');
   fs.writeFileSync(dir+'/comparison-status.json',JSON.stringify({checked_at:new Date().toISOString(),models:modelStatus}));
  }
  for(const model of ['gfs_seamless','ecmwf_ifs025']){
   try{
    const records=[];
    for(let i=0;i<comparisonPoints.length;i+=20){
     const p=comparisonPoints.slice(i,i+20),q=new URLSearchParams({latitude:p.map(x=>x[0]).join(','),longitude:p.map(x=>x[1]).join(','),hourly:comparisonFields.join(','),models:model,timezone:'Asia/Taipei',forecast_days:'4'});
     const r=await pacedForecast(q,p.length*2);
     if(r.status===429){await recordRateLimit(r);throw Error('rate_limit');}
     if(!r.ok){let detail='';try{const body=await r.json();detail=String(body.reason||body.error||'').slice(0,300);}catch{}throw Error('HTTP '+r.status+(detail?' '+detail:''));}
     const j=await r.json(),a=Array.isArray(j)?j:[j];
     if(a.length!==p.length||a.some(x=>!Array.isArray(x.hourly?.time)||!comparisonFields.every(f=>Array.isArray(x.hourly[f])&&x.hourly[f].length===x.hourly.time.length)))throw Error('schema');
     records.push(...a);
    }
    models[model]={fetched:Date.now(),records};
    modelStatus[model]={status:'success',fetched:models[model].fetched,points:records.length};
   }catch(e){modelStatus[model]={status:'failed',reason:String(e.message).slice(0,350),cause:e.cause?.code||e.cause?.name||null,cached_at:models[model]?.fetched||null};console.log('Comparison unavailable',model,e.name,e.message,'cause:',e.cause?.code||e.cause?.name||'none');if(e.message==='rate_limit'){if(model==='gfs_seamless')modelStatus.ecmwf_ifs025={status:'skipped_rate_limit',cached_at:models.ecmwf_ifs025?.fetched||null};publishComparison();break;}}
   publishComparison();
  }
 }

}catch(e){console.log('Forecast refresh failed; retaining previous published snapshot:',e.message);process.exitCode=2;}
