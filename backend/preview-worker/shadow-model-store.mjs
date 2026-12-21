// Archived-feature-only experimental runner. Exact source rows and model are kept in the isolated D1;
// never update a reviewed label, operational model or production D1.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {auditDatabase} from './learning-audit.mjs';
import {encodeSnapshot,decodeSnapshot} from './compression.mjs';
import {fields} from '../weather/preview_model.mjs';
export const POLICY='v50-weather-only-shadow-v1';
const hash=x=>createHash('sha256').update(x).digest('hex');
export function planShadow(rows){
 const valid=rows.filter(r=>r.formalTrainingEligible===false&&['positive','point-negative'].includes(r.label)&&['prospective-v5-unreviewed','retrospective-weather'].includes(r.track)&&['sunrise','sunset'].includes(r.period)&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&r.event===r.date+':'+r.period&&[.2,.4,.7,.9,1].includes(r.weight)&&fields.every(k=>Number.isFinite(r.features?.[k])&&r.features[k]>=0));
 if(valid.length!==rows.length||new Set(valid.map(r=>r.id)).size!==valid.length)throw Error('Invalid or duplicated shadow features');
 const sorted=valid.slice().sort((a,b)=>a.id.localeCompare(b.id));
 const days=[...new Set(sorted.map(r=>r.date))].sort();
 const cutoff=days.length>=3?days[Math.max(2,Math.floor(days.length*.8))]:null;
 const train=cutoff?sorted.filter(r=>r.date<cutoff):[],test=cutoff?sorted.filter(r=>r.date>=cutoff):[];
 const diverse=r=>new Set(r.map(o=>o.label)).size===2;
 const eligible=sorted.length>=30&&days.length>=3&&train.length>=6&&test.length>=4&&diverse(train)&&diverse(test);
 const data={policy:POLICY,featureKeys:fields,rows:sorted};
 return {...data,datasetSha256:hash(JSON.stringify(data)),eligible,cutoff,trainCount:train.length,testCount:test.length,days:days.length,formalTrainingEligible:false,operationalPromotion:false};
}
export async function openDB(){
 const {CLOUDFLARE_API_TOKEN,CLOUDFLARE_ACCOUNT_ID}=process.env;
 assert(CLOUDFLARE_API_TOKEN&&CLOUDFLARE_ACCOUNT_ID);
 const root='https://api.cloudflare.com/client/v4/accounts/'+CLOUDFLARE_ACCOUNT_ID+'/d1/database';
 const headers={Authorization:'Bearer '+CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'};
 async function req(url,body){const r=await fetch(url,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Preview D1 HTTP '+r.status);const j=await r.json();assert(j.success);return j.result}
 const db=(await req(root+'?name=taiwan-firecloud-v50-cache')).filter(x=>x.name==='taiwan-firecloud-v50-cache');assert(db.length===1&&/^[0-9a-f-]{36}$/i.test(db[0].uuid));
 return {prepare(sql){let params=[];const q={bind(...args){params=args;return q},async all(){const r=await req(root+'/'+db[0].uuid+'/query',{sql,params});assert(r.length===1&&r[0].success);return r[0]},async first(){return (await q.all()).results[0]??null},async run(){return q.all()}};return q}};
}
export async function restoreShadow(row,plan){
 if(!row)return null;
 const a=JSON.parse(await decodeSnapshot(row));
 if(row.policy!==POLICY||row.dataset_sha256!==plan.datasetSha256||a.dataset.datasetSha256!==plan.datasetSha256||JSON.stringify(a.dataset)!==JSON.stringify(plan)||a.report.datasetSha256!==plan.datasetSha256||a.report.operationalPromotion!==false||a.report.formalTrainingEligible!==false||a.report.status!=='experimental-date-heldout-complete'||hash(a.modelText)!==row.model_sha256||a.report.modelSha256!==row.model_sha256)throw Error('Stored shadow model identity or checksum mismatch');
 return a;
}
export async function saveShadow(db,plan,modelText,report,now=Date.now()){
 if(!plan.eligible||report.status!=='experimental-date-heldout-complete'||report.datasetSha256!==plan.datasetSha256||report.operationalPromotion!==false||report.formalTrainingEligible!==false||report.modelSha256!==hash(modelText)||modelText.length>500000)throw Error('Refuse non-shadow or malformed artifact');
 const payload=JSON.stringify({dataset:plan,report,modelText});
 const c=await encodeSnapshot(payload);
 const capacity=await db.prepare("SELECT id FROM v50_weather WHERE id='current'").all();
 if(!Number.isSafeInteger(capacity.meta?.size_after)||capacity.meta.size_after<=0||capacity.meta.size_after>=398000000)throw Error('D1 capacity unavailable');
 await db.prepare("INSERT INTO v50_shadow_models(policy,dataset_sha256,model_sha256,data,original_bytes,compressed_bytes,sha256,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(policy,dataset_sha256) DO NOTHING").bind(POLICY,plan.datasetSha256,report.modelSha256,c.data,c.originalBytes,c.compressedBytes,c.sha256,now).run();
 const after=await db.prepare("SELECT * FROM v50_shadow_models WHERE policy=? AND dataset_sha256=?").bind(POLICY,plan.datasetSha256).first();
 const a=await restoreShadow(after,plan);
 if(!a||a.modelText!==modelText||JSON.stringify(a.report)!==JSON.stringify(report))throw Error('Shadow artifact conflict; previous artifact preserved');
 return {status:'verified-d1-shadow-model-roundtrip',datasetSha256:plan.datasetSha256,modelSha256:report.modelSha256,archiveSha256:after.sha256};
}
async function main(){
 const dir=process.env.RUNNER_TEMP+'/v50-shadow';fs.mkdirSync(dir,{recursive:true});
 const write=(name,obj)=>fs.writeFileSync(dir+'/'+name,typeof obj==='string'?obj:JSON.stringify(obj));
 const db=await openDB();
 if(process.argv[2]==='prepare'){
  const audit=await auditDatabase(db,{includeSamples:true});
  const plan=planShadow(audit.shadowRows);
  write('input.json',plan);
  const prior=plan.eligible?await db.prepare("SELECT * FROM v50_shadow_models WHERE policy=? AND dataset_sha256=?").bind(POLICY,plan.datasetSha256).first():null;
  if(prior){
   const a=await restoreShadow(prior,plan);
   write('model.txt',a.modelText);write('report.json',{...a.report,artifactStatus:'verified-d1-shadow-model-restored',skippedUnchanged:true});
  }else if(!plan.eligible)write('report.json',{status:'blocked-insufficient-independent-research-pairs',samples:plan.rows.length,days:plan.days,trainCount:plan.trainCount,testCount:plan.testCount,formalTrainingEligible:false,operationalPromotion:false});
  console.log(JSON.stringify({status:prior?'unchanged-artifact-restored':plan.eligible?'eligible-shadow-holdout':'blocked-insufficient-independent-research-pairs',samples:plan.rows.length,days:plan.days,trainCount:plan.trainCount,testCount:plan.testCount,datasetSha256:plan.datasetSha256,providerCalls:0}));
 }else if(process.argv[2]==='save'){
  const plan=JSON.parse(fs.readFileSync(dir+'/input.json')),report=JSON.parse(fs.readFileSync(dir+'/report.json')),model=fs.readFileSync(dir+'/model.txt','utf8');
  const check=planShadow(plan.rows);assert.deepEqual(plan,check);
  const result=await saveShadow(db,plan,model,report);
  write('report.json',{...report,artifactStatus:result.status,artifactSha256:result.archiveSha256,skippedUnchanged:false});
  console.log(JSON.stringify(result));
 }else throw Error('Use prepare or save');
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1])await main();
