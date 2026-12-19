import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {planShadow,saveShadow,restoreShadow,POLICY} from './shadow-model-store.mjs';
import {fields} from '../weather/preview_model.mjs';
function fixture(n=30){
 return Array.from({length:n},(_,i)=>{
  const date='2026-12-'+String(16+Math.floor(i/10)),period='sunrise';
  return {id:'r'+i,date,event:date+':'+period,period,label:i%2?'positive':'point-negative',track:i<10?'retrospective-weather':'prospective-v5-unreviewed',weight:.7,features:Object.fromEntries(fields.map(f=>[f,10+i%10])),formalTrainingEligible:false};
 });
}
test('threshold and independent dates; duplicates and non-shadow labels rejected',()=>{
 const rows=fixture(),p=planShadow(rows);
 assert(p.eligible);assert.equal(p.trainCount,20);assert.equal(p.testCount,10);
 assert.equal(planShadow(rows.slice(0,29)).eligible,false);
 assert.equal(planShadow(rows.map(o=>({...o,date:'2026-12-16',event:'2026-12-16:sunrise'}))).eligible,false);
 assert.throws(()=>planShadow([...rows,rows[0]]),/duplicated/);
 assert.throws(()=>planShadow([{...rows[0],formalTrainingEligible:true}]),/Invalid/);
 assert.equal(planShadow(rows.slice().reverse()).datasetSha256,p.datasetSha256);
});
test('checksum, immutable D1 shadow artifact and stable feature backup (synthetic only)',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 sql.exec("INSERT INTO v50_weather VALUES('current','{}',0)");
 const db={prepare(q){let params=[];const st=sql.prepare(q);const x={bind(...a){params=a;return x},async all(){return {results:st.all(...params),meta:{size_after:100000}}},async first(){return st.get(...params)??null},async run(){return {meta:st.run(...params)}}};return x}};
 const p=planShadow(fixture());
 const m='synthetic model bytes; storage fixture only',sha=createHash('sha256').update(m).digest('hex');
 const report={status:'experimental-date-heldout-complete',datasetSha256:p.datasetSha256,modelSha256:sha,formalTrainingEligible:false,operationalPromotion:false};
 const v=await saveShadow(db,p,m,report);assert.equal(v.status,'verified-d1-shadow-model-roundtrip');
 const row=sql.prepare('SELECT * FROM v50_shadow_models').get();assert.deepEqual((await restoreShadow(row,p)).dataset,p);
 await assert.rejects(saveShadow(db,p,m,{...report,operationalPromotion:true}),/Refuse/);
 await assert.rejects(saveShadow(db,p,m+'different',{...report,modelSha256:createHash('sha256').update(m+'different').digest('hex')}),/conflict/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM v50_shadow_models').get().n,1);
 await assert.rejects(restoreShadow({...row,sha256:'corrupt'},p),/integrity/);
 // Rebuild the database from the protected artifact after weather eviction.
 sql.exec("DELETE FROM v50_weather");
 const retained=sql.prepare('SELECT * FROM v50_shadow_models').get();
 assert.equal((await restoreShadow(retained,p)).modelText,m);
 const rebuilt=new DatabaseSync(':memory:');
 try {
  rebuilt.exec(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  rebuilt.prepare('INSERT INTO v50_shadow_models(policy,dataset_sha256,model_sha256,data,original_bytes,compressed_bytes,sha256,created_at) VALUES(?,?,?,?,?,?,?,?)').run(retained.policy,retained.dataset_sha256,retained.model_sha256,retained.data,retained.original_bytes,retained.compressed_bytes,retained.sha256,retained.created_at);
  const recovered=await restoreShadow(rebuilt.prepare('SELECT * FROM v50_shadow_models').get(),p);
  assert.equal(recovered.modelText,m);assert.deepEqual(recovered.dataset,p);assert.deepEqual(recovered.report,report);
 } finally {rebuilt.close();}

});

test('isolated candidate activation and rollback preserve prior artifact and reject corrupted candidate',async()=>{
 const p=planShadow(fixture());
 const sql=new DatabaseSync(':memory:');
 try {
  sql.exec(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  const db={prepare(q){let params=[];const st=sql.prepare(q);const x={bind(...a){params=a;return x},async all(){return {results:st.all(...params),meta:{size_after:100000}}},async first(){return st.get(...params)??null},async run(){return {meta:st.run(...params)}}};return x}};
  const p2=planShadow(fixture().map(o=>({...o,weight:.8})));
  for(const [plan,m] of [[p,'fixture prior'],[p2,'fixture candidate']]){
   await saveShadow(db,plan,m,{status:'experimental-date-heldout-complete',datasetSha256:plan.datasetSha256,modelSha256:createHash('sha256').update(m).digest('hex'),formalTrainingEligible:false,operationalPromotion:false});
  }
  const get=plan=>sql.prepare('SELECT * FROM v50_shadow_models WHERE dataset_sha256=?').get(plan.datasetSha256);
  let active=await restoreShadow(get(p),p);
  const prior=active;
  active=await restoreShadow(get(p2),p2);
  assert.equal(active.modelText,'fixture candidate');
  await assert.rejects(restoreShadow({...get(p2),sha256:'corrupt'},p2),/integrity/);
  active=await restoreShadow(get(p),p);
  assert.deepEqual(active,prior);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM v50_shadow_models').get().n,2);
 } finally {sql.close();}
});
