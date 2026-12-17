// Candidate-only import; does not touch production reports, forecast cache or provider.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {decodeSnapshot} from './compression.mjs';
import {distanceKm} from '../weather/preview_path_lookup.mjs';
import {selectBlendedForecast} from '../weather/preview_model.mjs';
const sunset=process.argv.includes('--sunset');
const dawn17=process.argv.includes('--dec17-dawn');
assert(!(sunset&&dawn17));
const date=dawn17?'2026-12-17':'2026-12-16';
const nextDate=dawn17?'2026-12-18':'2026-12-17';
const batch=JSON.parse(fs.readFileSync(new URL(dawn17?'../../preview/evidence/2026-12-17-dawn-candidates.json':sunset?'../../preview/evidence/2026-12-16-sunset-candidates.json':'../../preview/evidence/2026-12-16-chat-candidates.json',import.meta.url)));
const observations=batch.observations;
assert(Array.isArray(observations)&&observations.length>0&&observations.length<=100);
assert.equal(new Set(observations.map(o=>o.id)).size,observations.length);
const rows=observations.map(o=>{
 const at=Date.parse(o.observedAt);
 assert((dawn17?/^dec17-chat-D\d\d$/:/^dec16-chat-(?:B|E)?\d\d$/).test(o.id)&&Number.isFinite(at)&&o.verified===false&&o.trainingEligible===false);
 assert(at>=Date.parse(date+'T00:00:00+08:00')&&at<Date.parse(nextDate+'T00:00:00+08:00'));
 assert((o.lat===null&&o.lon===null)||([o.lat,o.lon].every(Number.isFinite)&&o.lat>=21.1&&o.lat<=27.1&&o.lon>=117.4&&o.lon<=123));
 return {id:o.id,eventId:batch.eventId,observedAt:at,lat:o.lat,lon:o.lon,metadataStatus:o.metadataStatus,payload:JSON.stringify(o)};
});
assert.equal(rows.filter(r=>r.lat!==null).length,dawn17?batch.summary.locatedCount:batch.summary.userConfirmedCoordinateCount);
if(dawn17){
 assert.equal(batch.eventId,'2026-12-17-sunrise-chat-batch');
 assert.equal(observations.filter(o=>o.metadataStatus==='corrected-site-approximate-research-only').length,batch.summary.approximateCorrectedCoordinateCount);
 assert.equal(observations.filter(o=>o.coordinateSource==='user-supplied').length,batch.summary.userConfirmedCoordinateCount);
 for(const o of observations){
  assert(o.period==='sunrise'&&/^[0-9a-f]{64}$/.test(o.imageSha256)&&Number.isFinite(o.intensityVisual0to100)&&o.intensityVisual0to100>=0&&o.intensityVisual0to100<=100);
  if(o.originalCoordinate)assert(o.metadataStatus==='corrected-site-approximate-research-only'&&o.locationAccuracy==='approximate-site-only'&&o.coordinateReference);
 }
 assert.equal(new Set(observations.map(o=>o.imageSha256)).size,observations.length);
}
assert.equal(rows.length,batch.summary.candidates);
const complete=rows.filter(r=>r.lat!==null&&r.lon!==null);
assert.equal(new Set(complete.map(r=>JSON.stringify([r.observedAt,r.lat,r.lon]))).size,complete.length,'Duplicate site and capture time');
if(process.argv.includes('--validate-only')){console.log('Candidate validation PASS:',JSON.stringify({timestamps:rows.length,userConfirmedLocations:dawn17?batch.summary.userConfirmedCoordinateCount:rows.filter(r=>r.lat!==null).length,located:rows.filter(r=>r.lat!==null).length,trainingApproved:0}));process.exit(0);}
const {CLOUDFLARE_API_TOKEN,CLOUDFLARE_ACCOUNT_ID}=process.env;
assert(CLOUDFLARE_API_TOKEN&&CLOUDFLARE_ACCOUNT_ID);
const root='https://api.cloudflare.com/client/v4/accounts/'+CLOUDFLARE_ACCOUNT_ID+'/d1/database';
const headers={Authorization:'Bearer '+CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'};
async function request(url,body){
 const r=await fetch(url,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('Isolated D1 API HTTP '+r.status);
 const j=await r.json();
 if(j.success!==true)throw Error('Isolated D1 API reported failure');
 return j.result;
}
const dbs=await request(root+'?name=taiwan-firecloud-v50-cache');
const db=dbs.filter(d=>d.name==='taiwan-firecloud-v50-cache');
assert(db.length===1&&/^[0-9a-f-]{36}$/i.test(db[0].uuid),'Existing dedicated database required');
const endpoint=root+'/'+db[0].uuid+'/query';
async function sql(sql,params=[]){
 const r=await request(endpoint,{sql,params});
 assert(Array.isArray(r)&&r.length===1&&r[0].success===true,'Isolated D1 query failed');
 return r[0].results;
}
await sql("CREATE TABLE IF NOT EXISTS v50_observation_candidates (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, observed_at INTEGER NOT NULL, latitude REAL, longitude REAL, metadata_status TEXT NOT NULL, payload TEXT NOT NULL, training_eligible INTEGER NOT NULL DEFAULT 0 CHECK(training_eligible IN (0,1)), updated_at INTEGER NOT NULL)");
await sql(`INSERT INTO v50_observation_candidates(id,event_id,observed_at,latitude,longitude,metadata_status,payload,training_eligible,updated_at)
 SELECT json_extract(value,'$.id'),json_extract(value,'$.eventId'),json_extract(value,'$.observedAt'),json_extract(value,'$.lat'),json_extract(value,'$.lon'),json_extract(value,'$.metadataStatus'),json_extract(value,'$.payload'),0,?
 FROM json_each(?) WHERE 1
 ON CONFLICT(id) DO UPDATE SET event_id=excluded.event_id,observed_at=excluded.observed_at,latitude=excluded.latitude,longitude=excluded.longitude,metadata_status=excluded.metadata_status,payload=excluded.payload,updated_at=excluded.updated_at
 WHERE v50_observation_candidates.training_eligible=0`,[Date.now(),JSON.stringify(rows)]);
const stored=await sql("SELECT id,observed_at,latitude,longitude,metadata_status,payload,training_eligible FROM v50_observation_candidates WHERE event_id=? ORDER BY id",[batch.eventId]);
assert.equal(stored.length,rows.length);
for(const row of rows){const got=stored.find(r=>r.id===row.id);assert(got);assert.equal(got.observed_at,row.observedAt);assert.equal(got.latitude,row.lat);assert.equal(got.longitude,row.lon);assert.equal(got.metadata_status,row.metadataStatus);assert.equal(got.payload,row.payload);assert.equal(got.training_eligible,0);}
const counts=await sql("SELECT COUNT(*) AS archives FROM v50_forecast_evidence");
const eligibleTime=await sql("SELECT COUNT(*) AS candidates_with_prospective_archive FROM v50_observation_candidates o WHERE o.event_id=? AND o.latitude IS NOT NULL AND EXISTS (SELECT 1 FROM v50_forecast_evidence f WHERE f.available_at<=o.observed_at-3600000 AND f.fetched_at>=o.observed_at-86400000 AND f.fetched_at<=f.available_at)",[batch.eventId]);
console.log(JSON.stringify({status:'verified-preview-observation-import',candidates:stored.length,withTime:stored.length,withConfirmedLocation:dawn17?batch.summary.userConfirmedCoordinateCount:stored.filter(r=>r.latitude!==null).length,withLocatedSite:stored.filter(r=>r.latitude!==null).length,approximateCorrected:dawn17?batch.summary.approximateCorrectedCoordinateCount:0,formalTrainingEligible:stored.filter(r=>r.training_eligible===1).length,forecastArchiveCount:counts[0].archives,candidatesWithProspectiveArchive:eligibleTime[0].candidates_with_prospective_archive,providerCalls:0,productionWrites:0}));

if(sunset){
 const meta=await sql("SELECT fetched_at,available_at,sha256 FROM v50_forecast_evidence ORDER BY available_at DESC LIMIT 96");
 const H=3600000;
 const prospective=(a,r)=>a.fetched_at<=a.available_at&&a.available_at<=r.observedAt-H&&a.fetched_at>=r.observedAt-24*H;
 const needed=meta.filter(a=>rows.some(r=>prospective(a,r)));
 const checks=rows.map(r=>({id:r.id,hasProspective:needed.some(a=>prospective(a,r)),hasCompatibleGridHour:false}));
 // Only read candidate archives whose timing could qualify; integrity is checked before use.
 for(const a of needed){
  const [archive]=await sql("SELECT * FROM v50_forecast_evidence WHERE fetched_at=?",[a.fetched_at]);
  assert(archive&&archive.sha256===a.sha256);
  const snap=JSON.parse(await decodeSnapshot(archive));assert.equal(snap.fetchedAt,a.fetched_at);
  for(let i=0;i<rows.length;i++){
   const r=rows[i];if(!prospective(a,r)||checks[i].hasCompatibleGridHour)continue;
   for(const rec of snap.records??[]){
    const e=rec.models?.ecmwf_ifs,g=rec.models?.gfs_seamless;
    if(!e||!g||![e.latitude,e.longitude,g.latitude,g.longitude].every(Number.isFinite))continue;
    if(Math.max(distanceKm(r,{lat:e.latitude,lon:e.longitude}),distanceKm(r,{lat:g.latitude,lon:g.longitude}))>5)continue;
    if(e.hourly?.time?.some(t=>{const v=Date.parse(t+'+08:00');return Number.isFinite(v)&&Math.abs(v-r.observedAt)<=H/2&&v-a.available_at>=H&&selectBlendedForecast(rec.models,t)?.fusion==='ecmwf80-gfs20';})){checks[i].hasCompatibleGridHour=true;break;}
   }
  }
 }
 const total=await sql("SELECT COUNT(*) AS n FROM v50_observation_candidates WHERE event_id IN (?,?)",["2026-12-16-sunrise-chat-batch",batch.eventId]);
 console.log(JSON.stringify({status:"sunset-independent-archive-audit",candidates:rows.length,withProspective:checks.filter(c=>c.hasProspective).length,compatibleGridHour:checks.filter(c=>c.hasCompatibleGridHour).length,checks,dayTotal:total[0].n,formalTrainingEligible:0,notes:"No candidate label is promoted; diagnostic only."}));
}

if(dawn17){
 const {researchMatch,RESEARCH_POLICY}=await import('./research-pairing.mjs');
 const meta=await sql("SELECT fetched_at,available_at,sha256 FROM v50_forecast_evidence ORDER BY available_at DESC LIMIT 96");
 const M=60000,H=60*M;
 const needed=meta.filter(a=>rows.some(r=>a.fetched_at<=a.available_at&&a.available_at<=r.observedAt-RESEARCH_POLICY.minLeadMinutes*M&&a.fetched_at>=r.observedAt-24*H));
 const archives=[];
 for(const a of needed){
  const [archive]=await sql("SELECT * FROM v50_forecast_evidence WHERE fetched_at=?",[a.fetched_at]);
  assert(archive&&archive.sha256===a.sha256);
  const snapshot=JSON.parse(await decodeSnapshot(archive));
  assert(snapshot.fetchedAt===a.fetched_at&&Array.isArray(snapshot.records));
  archives.push({fetchedAt:a.fetched_at,availableAt:a.available_at,sha256:a.sha256,records:snapshot.records});
 }
 const matches=observations.map(o=>({o,r:researchMatch(o,archives,undefined)}));
 console.log(JSON.stringify({status:'dec17-dawn-real-archive-research-audit',candidates:matches.length,archiveCount:meta.length,prospectiveArchives:archives.length,matched:matches.filter(x=>x.r.independent).length,formalWeatherConditionsAtUserSuppliedSites:matches.filter(x=>!x.o.originalCoordinate&&x.r.independent?.formalWeatherConditions).length,formalTrainingEligible:0,providerCalls:0,productionWrites:0,details:matches.map(({o,r})=>({id:o.id,track:r.selected?.track??'unmatched',distanceKm:r.selected?.distanceKm??null,leadMinutes:r.selected?.leadMinutes??null,coordinateStatus:o.metadataStatus,diagnostic:r.diagnostic}))}));
}
