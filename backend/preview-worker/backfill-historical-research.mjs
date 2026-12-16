import fs from 'node:fs';
import assert from 'node:assert/strict';
import {encodeSnapshot,decodeSnapshot} from './compression.mjs';
import {distanceKm} from '../weather/preview_path_lookup.mjs';
import {fields,selectForecastAt} from '../weather/preview_model.mjs';
const obs=['2026-12-16-chat-candidates.json','2026-12-16-sunset-candidates.json'].flatMap(f=>JSON.parse(fs.readFileSync(new URL('../../preview/evidence/'+f,import.meta.url))).observations);
assert.equal(obs.length,38);assert.equal(new Set(obs.map(o=>o.id)).size,38);
const root='https://api.cloudflare.com/client/v4/accounts/'+process.env.CLOUDFLARE_ACCOUNT_ID+'/d1/database';
assert(process.env.CLOUDFLARE_API_TOKEN&&process.env.CLOUDFLARE_ACCOUNT_ID);
const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'};
async function req(url,body){const r=await fetch(url,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('D1 HTTP '+r.status);const j=await r.json();assert(j.success);return j.result;}
const dbs=(await req(root+'?name=taiwan-firecloud-v50-cache')).filter(x=>x.name==='taiwan-firecloud-v50-cache');assert.equal(dbs.length,1);
async function sql(sql,params=[]){const r=await req(root+'/'+dbs[0].uuid+'/query',{sql,params});assert(r[0].success);return r[0].results;}
const ids=await sql("SELECT id FROM v50_observation_candidates WHERE event_id IN (?,?)",['2026-12-16-sunrise-chat-batch','2026-12-16-sunset-chat-batch']);assert.deepEqual(ids.map(x=>x.id).sort(),obs.map(x=>x.id).sort());
await sql("CREATE TABLE IF NOT EXISTS v50_historical_research_cache (id TEXT PRIMARY KEY,data TEXT NOT NULL,original_bytes INTEGER NOT NULL,compressed_bytes INTEGER NOT NULL,sha256 TEXT NOT NULL)");
const points=[...new Map(obs.filter(o=>Number.isFinite(o.lat)&&Number.isFinite(o.lon)).map(o=>{const p=[Math.round(o.lat*4)/4,Math.round(o.lon*4)/4];return [p.join(','),p]})).values()];
assert(points.length<=38&&points.length>0);
const day='2026-12-16',records=new Map();let providerCalls=0;
for(const model of ['ecmwf_ifs','gfs_seamless']){
 const key='historical-forecast-v1:'+day+':'+model+':'+points.map(p=>p.join(',')).join(';');
 const [cached]=await sql('SELECT * FROM v50_historical_research_cache WHERE id=?',[key]);
 let rows;
 if(cached)rows=JSON.parse(await decodeSnapshot(cached));
 else{
 const q=new URLSearchParams({latitude:points.map(p=>p[0]).join(','),longitude:points.map(p=>p[1]).join(','),models:model,hourly:fields.join(','),start_date:day,end_date:day,timezone:'Asia/Taipei'});
 providerCalls++;const res=await fetch('https://historical-forecast-api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(45000)});
 if(!res.ok)throw Error('Historical forecast '+model+' HTTP '+res.status+' '+(await res.text()).slice(0,300));
 const raw=await res.json();rows=Array.isArray(raw)?raw:[raw];assert.equal(rows.length,points.length);
 assert(rows.every(r=>r.utc_offset_seconds===28800&&r.hourly?.time?.length&&fields.every(f=>Array.isArray(r.hourly[f])&&r.hourly[f].length===r.hourly.time.length)));
 const c=await encodeSnapshot(JSON.stringify(rows));
 await sql('INSERT INTO v50_historical_research_cache VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',[key,c.data,c.originalBytes,c.compressedBytes,c.sha256]);
 const [stored]=await sql('SELECT * FROM v50_historical_research_cache WHERE id=?',[key]);assert.equal(await decodeSnapshot(stored),JSON.stringify(rows));
 }
 rows.forEach((r,i)=>{const k=points[i].join(',');if(!records.has(k))records.set(k,{});records.get(k)[model]=r;});
}
const pairs=obs.map(o=>{
 const time=typeof o.observedAt==='string'?o.observedAt.slice(0,16):null;
 const candidates=[];const seen=new Set();
 if(time&&Number.isFinite(o.lat)&&Number.isFinite(o.lon))for(const models of records.values()){
 const e=models.ecmwf_ifs,g=models.gfs_seamless;if(!e||!g||![e.latitude,e.longitude,g.latitude,g.longitude].every(Number.isFinite))continue;
 const km=Math.max(distanceKm(o,{lat:e.latitude,lon:e.longitude}),distanceKm(o,{lat:g.latitude,lon:g.longitude}));
 const key=[e.latitude,e.longitude,g.latitude,g.longitude].join(',');if(km>=50||seen.has(key))continue;
 const s=selectForecastAt(models,time);if(s?.fusion!=='ecmwf80-gfs20')continue;seen.add(key);candidates.push({km,values:s.values});
 }
 const nodes=candidates.sort((a,b)=>a.km-b.km).slice(0,4);if(nodes[0]?.km<=5)nodes.splice(1);
 if(!nodes.length||(nodes[0].km>15&&nodes.length<2))return {id:o.id,status:'unmatched',formalTrainingEligible:false};
 const max=Math.max(...nodes.map(n=>n.km)),w=nodes.map(n=>1/Math.max(1,n.km)**2),sum=w.reduce((a,b)=>a+b,0);
 return {id:o.id,status:'historical-research-paired',source:'historical-forecast-api',observedAt:o.observedAt,label:o.label,period:o.period,gridCount:nodes.length,maxDistanceKm:max,spatialWeight:max<=5?1:max<=15?.9:max<=25?.7:max<=35?.4:.2,fields:Object.fromEntries(fields.map(f=>[f,nodes.reduce((v,n,i)=>v+n.values[f]*w[i],0)/sum])),formalTrainingEligible:false};
});
await sql("CREATE TABLE IF NOT EXISTS v50_historical_research_pairs (id TEXT PRIMARY KEY,payload TEXT NOT NULL)");
for(const p of pairs)await sql('INSERT INTO v50_historical_research_pairs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',[p.id,JSON.stringify(p)]);
const stored=await sql('SELECT id,payload FROM v50_historical_research_pairs');for(const p of pairs)assert.equal(stored.find(x=>x.id===p.id)?.payload,JSON.stringify(p));
fs.writeFileSync(process.env.RUNNER_TEMP+'/v50-historical-research.json',JSON.stringify(pairs));
console.log(JSON.stringify({status:'historical-research-roundtrip-pass',observations:obs.length,paired:pairs.filter(p=>p.status==='historical-research-paired').length,providerCalls,uniquePoints:points.length,formalTrainingEligible:0,details:pairs.map(p=>({id:p.id,status:p.status,maxDistanceKm:p.maxDistanceKm}))}));
