// User-provided public-webcam metadata; do not distribute the image or invent a fire-cloud grade.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const batches=['2026-12-18','2026-12-19'].map(day=>JSON.parse(fs.readFileSync(new URL('../../preview/evidence/'+day+'-dawn-candidates.json',import.meta.url))));
for(const batch of batches){
assert(batch.observations.length>0&&batch.observations.length<=100&&new Set(batch.observations.map(o=>o.id)).size===batch.observations.length);
for(const o of batch.observations){assert(['fog-obscured','positive','point-negative'].includes(o.label)&&o.verified===false&&o.trainingEligible===false&&o.grade===undefined);const at=Date.parse(o.observedAt);assert(Number.isFinite(at)&&o.lat>=21.1&&o.lat<=27.1&&o.lon>=117.4&&o.lon<=123);}
const {CLOUDFLARE_API_TOKEN,CLOUDFLARE_ACCOUNT_ID}=process.env;assert(CLOUDFLARE_API_TOKEN&&CLOUDFLARE_ACCOUNT_ID);
const root='https://api.cloudflare.com/client/v4/accounts/'+CLOUDFLARE_ACCOUNT_ID+'/d1/database';
const headers={Authorization:'Bearer '+CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'};
async function req(url,body){const r=await fetch(url,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Isolated D1 HTTP '+r.status);const j=await r.json();assert(j.success);return j.result}
const db=(await req(root+'?name=taiwan-firecloud-v50-cache')).filter(x=>x.name==='taiwan-firecloud-v50-cache');assert(db.length===1&&/^[0-9a-f-]{36}$/i.test(db[0].uuid));
async function sql(sql,params=[]){const r=await req(root+'/'+db[0].uuid+'/query',{sql,params});assert(r.length===1&&r[0].success);return r[0].results}
await sql("CREATE TABLE IF NOT EXISTS v50_observation_candidates (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, observed_at INTEGER NOT NULL, latitude REAL, longitude REAL, metadata_status TEXT NOT NULL, payload TEXT NOT NULL, training_eligible INTEGER NOT NULL DEFAULT 0 CHECK(training_eligible IN (0,1)), updated_at INTEGER NOT NULL)");
let prior=0,added=0;
for(const o of batch.observations){
const at=Date.parse(o.observedAt),payload=JSON.stringify(o);
const before=await sql("SELECT id,payload,training_eligible FROM v50_observation_candidates WHERE id=? OR (observed_at=? AND latitude=? AND longitude=?)",[o.id,at,o.lat,o.lon]);
if(!before.length)await sql("INSERT INTO v50_observation_candidates(id,event_id,observed_at,latitude,longitude,metadata_status,payload,training_eligible,updated_at) SELECT ?,?,?,?,?,?,?,0,? WHERE NOT EXISTS(SELECT 1 FROM v50_observation_candidates WHERE observed_at=? AND latitude=? AND longitude=?) ON CONFLICT(id) DO NOTHING",[o.id,batch.eventId,at,o.lat,o.lon,o.metadataStatus,payload,Date.now(),at,o.lat,o.lon]);
const after=await sql("SELECT id,payload,training_eligible FROM v50_observation_candidates WHERE id=? OR (observed_at=? AND latitude=? AND longitude=?)",[o.id,at,o.lat,o.lon]);
assert(after.length===1&&after[0].id===o.id&&after[0].payload===payload&&after[0].training_eligible===0,'Conflicting observation identity; no replacement');
if(before.length)prior++;else added++;
}
console.log(JSON.stringify({status:'verified-new-dawn-observation-import',candidates:batch.observations.length,alreadyPresent:prior,added,formalTrainingEligible:0,providerCalls:0,productionWrites:0}));

}
