import fs from 'node:fs';
import assert from 'node:assert/strict';
import {stageSample,TRAINING_POLICY,FEATURE_KEYS} from './weak-training.mjs';
const root='https://api.cloudflare.com/client/v4/accounts/'+process.env.CLOUDFLARE_ACCOUNT_ID+'/d1/database';
assert(process.env.CLOUDFLARE_API_TOKEN&&process.env.CLOUDFLARE_ACCOUNT_ID);
const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'};
async function req(url,body){const r=await fetch(url,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('D1 HTTP '+r.status);const j=await r.json();assert(j.success===true);return j.result;}
const db=(await req(root+'?name=taiwan-firecloud-v50-cache')).filter(x=>x.name==='taiwan-firecloud-v50-cache');assert(db.length===1&&/^[0-9a-f-]{36}$/i.test(db[0].uuid));
async function sql(sql,params=[]){const r=await req(root+'/'+db[0].uuid+'/query',{sql,params});assert(r.length===1&&r[0].success===true);return r[0].results;}
const raw=await sql("SELECT o.id,o.event_id,o.payload AS observation,p.payload AS research FROM v50_observation_candidates o JOIN v50_observation_research_pairs p ON p.observation_id=o.id WHERE p.policy=? AND o.event_id IN (?,?) ORDER BY o.id",['v50-research-pairing-1','2026-12-16-sunrise-chat-batch','2026-12-16-sunset-chat-batch']);
const expectedIds=['2026-12-16-chat-candidates.json','2026-12-16-sunset-candidates.json'].flatMap(f=>JSON.parse(fs.readFileSync(new URL('../../preview/evidence/'+f,import.meta.url))).observations.map(o=>o.id));
assert.equal(new Set(expectedIds).size,expectedIds.length);
assert.deepEqual(raw.map(r=>r.id).sort(),expectedIds.slice().sort());
const rows=raw.map(r=>stageSample({...JSON.parse(r.observation),eventId:r.event_id},JSON.parse(r.research)));assert.equal(new Set(rows.map(r=>r.id)).size,expectedIds.length);
await sql("CREATE TABLE IF NOT EXISTS v50_weak_training_samples (observation_id TEXT NOT NULL, policy TEXT NOT NULL, sample_weight REAL NOT NULL CHECK(sample_weight>0), label INTEGER NOT NULL CHECK(label IN(0,1)), payload TEXT NOT NULL, formal_training_approved INTEGER NOT NULL DEFAULT 0 CHECK(formal_training_approved=0), updated_at INTEGER NOT NULL, PRIMARY KEY(observation_id,policy))");
for(let i=0;i<rows.length;i+=8){const items=rows.slice(i,i+8).map(r=>({id:r.id,policy:r.policy,weight:r.weight,label:r.label,payload:JSON.stringify(r)}));await sql(`INSERT INTO v50_weak_training_samples(observation_id,policy,sample_weight,label,payload,formal_training_approved,updated_at)
SELECT json_extract(value,'$.id'),json_extract(value,'$.policy'),json_extract(value,'$.weight'),json_extract(value,'$.label'),json_extract(value,'$.payload'),0,? FROM json_each(?) WHERE 1
ON CONFLICT(observation_id,policy) DO UPDATE SET sample_weight=excluded.sample_weight,label=excluded.label,payload=excluded.payload,updated_at=excluded.updated_at`,[Date.now(),JSON.stringify(items)]);}
const stored=await sql("SELECT observation_id,sample_weight,label,payload,formal_training_approved FROM v50_weak_training_samples WHERE policy=?",[TRAINING_POLICY]);assert.equal(stored.length,rows.length);
for(const row of rows){const x=stored.find(a=>a.observation_id===row.id);assert(x&&x.payload===JSON.stringify(row)&&x.label===row.label&&Math.abs(x.sample_weight-row.weight)<1e-12&&x.formal_training_approved===0);}
const groups=new Set(rows.map(r=>r.group));const positive=rows.filter(r=>r.label===1).length;const summary={status:'verified-full-weak-training-pool',samples:rows.length,positive,negative:rows.length-positive,distinctDays:groups.size,formalTrainingApproved:0,holdoutPossible:groups.size>=2,providerCalls:0,operationalPromotion:false};
fs.writeFileSync(process.env.RUNNER_TEMP+'/v50-weak-training.json',JSON.stringify({summary,featureKeys:FEATURE_KEYS,rows}));
console.log(JSON.stringify(summary));
