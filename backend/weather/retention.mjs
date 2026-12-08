// V1.8.3: read-only retention planning. No DELETE or UPDATE operations.
export function planRetention(manifests,reports,now,dbBytes,archiveBytes,activeFetched=null){
 const cutoff=now-30*86400000;
 const refs=new Set(),times=[];let unsafe=false;
 for(const r of reports){
  const t=Date.parse(r.observed_at);if(!Number.isFinite(t)){unsafe=true;continue;}times.push(t);
  try{const p=JSON.parse(r.payload);if(!p||typeof p!=='object'||Array.isArray(p))throw Error();const f=p.forecast_match;if(f){if(!Number.isFinite(f.fetched)||!/^[a-f0-9]{64}$/.test(f.sha256))unsafe=true;else{refs.add(f.fetched);refs.add(f.sha256);}}}catch{unsafe=true;}
 }
 const candidates=[];let protectedCount=0;
 for(const m of manifests){
  if(unsafe||!Number.isFinite(m.fetched)||!Number.isFinite(m.bytes)||m.bytes<0||m.fetched>=cutoff||m.fetched===activeFetched||refs.has(m.fetched)||refs.has(m.sha256)||times.some(t=>m.fetched>=t-86400000&&m.fetched<=t-3600000)){protectedCount++;continue;}
  candidates.push(m);
 }
 const pressure=!Number.isFinite(dbBytes)||!Number.isFinite(archiveBytes)?'unknown':dbBytes>=315000000||archiveBytes>=90000000?'critical':dbBytes>=262500000||archiveBytes>=75000000?'warning':'normal';
 return {mode:'preview_only',deletion_enabled:false,retention_days:30,pressure,blocked:unsafe||pressure==='unknown',reports_protected:reports.length,archive_protected:protectedCount,archive_candidates:candidates.length,archive_candidate_bytes:candidates.reduce((n,m)=>n+m.bytes,0),oldest_candidate:candidates.length?Math.min(...candidates.map(m=>m.fetched)):null};
}
export async function retentionPreview(query,now,dbBytes,archiveBytes){
 const tables=await query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('central_reports','forecast_archive_manifest','shared_forecast_cache')");
 if(tables.length!==3)return {mode:'preview_only',deletion_enabled:false,blocked:true,reason:'schema_missing'};
 const reports=await query("SELECT observed_at,payload FROM central_reports LIMIT 20001");
 const manifests=await query("SELECT fetched,bytes,sha256 FROM forecast_archive_manifest LIMIT 10001");
 if(reports.length>=20001||manifests.length>=10001)return {mode:'preview_only',deletion_enabled:false,blocked:true,reason:'scan_limit'};
 const active=await query('SELECT payload FROM shared_forecast_cache WHERE slot=0');
 let activeFetched=null;try{if(active.length){activeFetched=JSON.parse(active[0].payload).fetched;if(!Number.isFinite(activeFetched))throw Error();}}catch{return {mode:'preview_only',deletion_enabled:false,blocked:true,reason:'invalid_active_cache'};}
 const plan=planRetention(manifests,reports,now,dbBytes,archiveBytes,activeFetched);
 // CWA observations are not deletion candidates until dependency tracking is available.
 const cwa=await query("SELECT COUNT(*) AS n FROM weather_snapshots WHERE provider='CWA' AND dataset_id='O-A0001-001' AND observed_at<?",[new Date(now-30*86400000).toISOString().replace('.000Z','+00:00').replace(/\.\d{3}Z$/,'+00:00')]);
 return {...plan,cwa_older_rows:cwa[0]?.n??null,cwa_deletion_enabled:false};
}
