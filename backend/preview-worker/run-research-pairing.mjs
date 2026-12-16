import fs from 'node:fs';
import assert from 'node:assert/strict';
import {decodeSnapshot} from './compression.mjs';
import {researchMatch,RESEARCH_POLICY} from './research-pairing.mjs';
const root='https://api.cloudflare.com/client/v4/accounts/'+process.env.CLOUDFLARE_ACCOUNT_ID+'/d1/database';
assert(process.env.CLOUDFLARE_API_TOKEN&&process.env.CLOUDFLARE_ACCOUNT_ID);
const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'};
async function req(url,body){const r=await fetch(url,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('D1 HTTP '+r.status);const j=await r.json();assert(j.success===true);return j.result;}
const dbs=(await req(root+'?name=taiwan-firecloud-v50-cache')).filter(x=>x.name==='taiwan-firecloud-v50-cache');
assert(dbs.length===1&&/^[0-9a-f-]{36}$/i.test(dbs[0].uuid));
const endpoint=root+'/'+dbs[0].uuid+'/query';
async function sql(sql,params=[]){const r=await req(endpoint,{sql,params});assert(r.length===1&&r[0].success===true);return r[0].results;}
const batches=['2026-12-16-chat-candidates.json','2026-12-16-sunset-candidates.json'].map(f=>JSON.parse(fs.readFileSync(new URL('../../preview/evidence/'+f,import.meta.url))));
const source=new Map(batches.map(b=>[b.eventId,b.historicalContext]));
const rows=await sql("SELECT id,event_id,payload FROM v50_observation_candidates WHERE event_id IN (?,?) ORDER BY id",batches.map(b=>b.eventId));const expectedIds=batches.flatMap(b=>b.observations.map(o=>o.id));
assert.equal(new Set(expectedIds).size,expectedIds.length,'Duplicate source observation IDs');
assert.deepEqual(rows.map(r=>r.id).sort(),expectedIds.slice().sort(),'D1 observation IDs must exactly match source manifests');
const obs=rows.map(r=>{const o=JSON.parse(r.payload);assert(o.id===r.id&&o.trainingEligible===false);return {...o,eventId:r.event_id};});
const meta=await sql("SELECT fetched_at,available_at,sha256 FROM v50_forecast_evidence ORDER BY available_at DESC LIMIT 96");
const selected=meta.filter(a=>obs.some(o=>{const t=Date.parse(o.observedAt);return a.available_at<=t-30*60000&&a.fetched_at>=t-86400000&&a.fetched_at<=a.available_at;}));
const archives=[];
for(const a of selected){const [r]=await sql("SELECT * FROM v50_forecast_evidence WHERE fetched_at=?",[a.fetched_at]);assert(r&&r.sha256===a.sha256);const x=JSON.parse(await decodeSnapshot(r));assert(x.fetchedAt===a.fetched_at&&Array.isArray(x.records));archives.push({fetchedAt:a.fetched_at,availableAt:a.available_at,sha256:a.sha256,records:x.records});}
const result=obs.map(o=>researchMatch(o,archives,source.get(o.eventId)));
await sql("CREATE TABLE IF NOT EXISTS v50_observation_research_pairs (observation_id TEXT NOT NULL, policy TEXT NOT NULL, track TEXT NOT NULL, payload TEXT NOT NULL, formal_training_eligible INTEGER NOT NULL DEFAULT 0 CHECK(formal_training_eligible=0), updated_at INTEGER NOT NULL, PRIMARY KEY(observation_id,policy))");
for(let i=0;i<result.length;i+=8){const data=result.slice(i,i+8).map(r=>({id:r.id,policy:r.policy,track:r.selected?.track??'unmatched',payload:JSON.stringify(r)}));await sql(`INSERT INTO v50_observation_research_pairs(observation_id,policy,track,payload,formal_training_eligible,updated_at)
SELECT json_extract(value,'$.id'),json_extract(value,'$.policy'),json_extract(value,'$.track'),json_extract(value,'$.payload'),0,? FROM json_each(?) WHERE 1
ON CONFLICT(observation_id,policy) DO UPDATE SET track=excluded.track,payload=excluded.payload,updated_at=excluded.updated_at`,[Date.now(),JSON.stringify(data)]);}
const stored=await sql("SELECT observation_id,track,payload,formal_training_eligible FROM v50_observation_research_pairs WHERE policy=?",[RESEARCH_POLICY.version]);assert.equal(stored.length,result.length);
for(const r of result){const got=stored.find(s=>s.observation_id===r.id);assert(got&&got.payload===JSON.stringify(r)&&got.formal_training_eligible===0);}
const tracks={};for(const r of result){const k=r.selected?.track??'unmatched';tracks[k]=(tracks[k]??0)+1;}
console.log(JSON.stringify({status:'verified-research-pairing',observations:result.length,tracks,independent:result.filter(r=>r.independent).length,sharedContext:result.filter(r=>r.shared).length,formalWeatherConditions:result.filter(r=>r.independent?.formalWeatherConditions).length,formalTrainingEligible:0,providerCalls:0,details:result.map(r=>({id:r.id,track:r.selected?.track??'unmatched',distanceKm:r.selected?.distanceKm??null,leadMinutes:r.selected?.leadMinutes??null,diagnostic:r.diagnostic}))}));
