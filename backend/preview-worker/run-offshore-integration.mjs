import assert from 'node:assert/strict';
import {sharedProviderDecision} from './index.mjs';
import {supplementOffshore} from '../weather/preview_offshore_gap.mjs';
import {encodeSnapshot,decodeSnapshot} from './compression.mjs';
const now=Date.now(),root='https://api.cloudflare.com/client/v4/accounts/'+process.env.CLOUDFLARE_ACCOUNT_ID+'/d1/database';
assert(process.env.CLOUDFLARE_API_TOKEN&&process.env.CLOUDFLARE_ACCOUNT_ID);
const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'};
async function req(url,body){const r=await fetch(url,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('D1 HTTP '+r.status);const j=await r.json();assert(j.success);return j.result;}
const db=(await req(root+'?name=taiwan-firecloud-v50-cache')).filter(x=>x.name==='taiwan-firecloud-v50-cache');assert.equal(db.length,1);
async function sql(sql,params=[]){const r=await req(root+'/'+db[0].uuid+'/query',{sql,params});assert(r[0].success);return r[0];}
const owner=crypto.randomUUID();
const lock=await sql("INSERT INTO v50_lock(id,expires_at,owner) VALUES('refresh',?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at,owner=excluded.owner WHERE v50_lock.expires_at<=?",[now+3600000,owner,now]);
assert.equal(lock.meta.changes,1,'Active refresh lease; no provider calls');
try{
 const current=await sql("SELECT payload FROM v50_weather WHERE id='current'");
 assert(current.meta.size_after>0&&current.meta.size_after<390000000);
 const snapshot=JSON.parse(current.results[0].payload);
 assert(Number.isFinite(snapshot.cooldownUntil)&&snapshot.cooldownUntil<=now,'Existing provider cooldown');
 await sql("CREATE TABLE IF NOT EXISTS v50_offshore_supplement (id TEXT PRIMARY KEY,data TEXT NOT NULL,original_bytes INTEGER NOT NULL,compressed_bytes INTEGER NOT NULL,sha256 TEXT NOT NULL)");
 const prior=(await sql("SELECT * FROM v50_offshore_supplement WHERE id='current'")).results[0];
 const previous=prior?JSON.parse(await decodeSnapshot(prior)):null;
 const response=await fetch('https://taiwan-firecloud-v50-preview.pages.dev/preview/shared-cache/forecast.json',{signal:AbortSignal.timeout(20000)});assert(response.ok);
 const shared=await response.json();assert(shared.fetched<=now&&now-shared.fetched<=43200000);
 const time=new Date(Math.ceil(now/3600000)*3600000+28800000).toISOString().slice(0,16);
 const events=[[25.1,121.45],[23.85,120.35],[22.85,120.25],[22.04,121.55]].flatMap(([lat,lon])=>[110,250].map(azimuth=>({lat,lon,azimuth,elevation:0,time})));
 const result=await supplementOffshore(snapshot,shared,events,{now,previous,reserve:async n=>{
 const day=new Date(now).toISOString().slice(0,10);
 const base='https://raw.githubusercontent.com/tallahassee7788/Taiwan-FireCloud-AI/main/frontend/weather/';
 const read=async name=>{const r=await fetch(base+name,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Shared accounting unavailable');return r.json();};
 const [status,quota,usage]=await Promise.all([read('forecast-status.json'),read('quota-status.json'),sql("SELECT reserved FROM v50_quota WHERE day=?",[day])]);
 const decision=sharedProviderDecision(status,quota,{now,reserved:Number(usage.results[0]?.reserved??0),reserve:n,notBefore:process.env.V50_REFRESH_NOT_BEFORE});
 console.log(JSON.stringify({offshoreBudget:decision.status}));
 if(decision.status!=='shared-budget-pass')return false;
 const q=await sql("INSERT INTO v50_quota(day,reserved) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET reserved=reserved+excluded.reserved WHERE reserved+excluded.reserved<=3000",[day,n]);return q.meta.changes===1;
 }});
 if(result.supplemental){
 const payload=JSON.stringify(result.supplemental),c=await encodeSnapshot(payload);
 await sql("INSERT INTO v50_offshore_supplement VALUES('current',?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,original_bytes=excluded.original_bytes,compressed_bytes=excluded.compressed_bytes,sha256=excluded.sha256",[c.data,c.originalBytes,c.compressedBytes,c.sha256]);
 const stored=(await sql("SELECT * FROM v50_offshore_supplement WHERE id='current'")).results[0];assert.equal(await decodeSnapshot(stored),payload);
 }
 console.log(JSON.stringify({status:result.status,providerCalls:result.providerCalls,points:result.points.length,coverage:result.paths?.map(p=>p.coverage),stored:!!result.supplemental}));
 assert(['sample-coverage-pass','no-gaps'].includes(result.status),'Real offshore coverage not complete');
}finally{await sql("DELETE FROM v50_lock WHERE id='refresh' AND owner=?",[owner]);}
