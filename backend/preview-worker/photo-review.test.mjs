import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {photoReview,reviewedInputs,catchUpReviewed} from './photo-review.mjs';
const sql=new DatabaseSync(':memory:');
sql.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
const db={prepare(q){const s=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},first(){return s.get(...args)},all(){return {results:s.all(...args)}},run(){return {meta:s.run(...args)}}}},batch:a=>a.map(s=>s.run())};
const pass=crypto.randomUUID(),origin='https://taiwan-firecloud-v50-preview.pages.dev';
globalThis.fetch=async(url,o)=>{
 assert.equal(o.redirect,'manual');
 assert.equal(url,'https://taiwan-firecloud-reports.asusm6nb.workers.dev/admin/reports?action=stats');
 return Response.json({rows:[]},{status:o.headers.Authorization==='Bearer '+pass?200:401});
};
const send=(action,token,data={},from=origin)=>photoReview(new Request('https://example.test/weather/photo-review?action='+action,{method:'POST',headers:{Origin:from,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)}),{V50_CACHE:db,REPORTS_AUTH:{fetch:globalThis.fetch}});
const call=async(...args)=>{const r=await send(...args);assert.equal(r.status,200);return r.json()};
assert.equal((await send('login',pass,{},'https://other.test')).status,403);
assert.equal((await send('login',crypto.randomUUID())).status,401);
assert.equal((await send('list',pass)).status,401);
const service=globalThis.fetch;
for(const status of [302,503,200]){
 globalThis.fetch=async()=>Response.json({},{status});
 const failed=await send('login',pass);
 assert.equal(failed.status,503);
 assert.equal((await failed.json()).reason,status===200?'response':'service');
}
globalThis.fetch=service;
const mobile=(await call('login',pass)).session,pc=(await call('login',pass)).session;
const row={id:'a',observed_at:'2026-12-18T17:00+08:00',latitude:24,longitude:121,period:'sunset',grade:2,note:'雲',verified:true,photo_color_features:{color_index:33}};
const data={row,thumbnail:'data:image/jpeg;base64,/9j/2Q=='};
assert.equal((await send('sync',mobile,{row,thumbnail:'bad'})).status,400);
await call('sync',mobile,data);
assert.equal((await call('list',pc)).rows[0].thumbnail,data.thumbnail);
assert.equal((await reviewedInputs(db,[])).length,0);
const confirm={id:row.id,grade:3,removePhoto:true};
assert.equal((await send('verify',pc,{...confirm,removePhoto:false})).status,400);
await call('verify',pc,confirm);
assert.equal((await send('verify',mobile,confirm)).status,409);
assert.equal((await call('sync',mobile,data)).final_grade,3);
assert.equal((await call('list',mobile)).rows.length,0);
const saved=(await call('list',mobile,{reviewed:true})).rows[0];
assert.equal(saved.thumbnail,null);
assert.equal(JSON.parse(saved.payload).photo_color_features.color_index,33);
assert.equal((await reviewedInputs(db,[]))[0].grade,3);
const fog={...row,id:'fog',fog:'濃霧、雲海',sky_visibility:'完全遮蔽',grade:null};
assert.equal((await send('sync',pc,{...data,row:{...fog,grade:0}})).status,400);
assert.equal((await send('sync',pc,{...data,row:{...fog,fog:'無霧、雲海'}})).status,400);
await call('sync',pc,{...data,row:fog});
assert.equal(JSON.parse((await call('list',pc)).rows[0].payload).fog,'濃霧、雲海');
assert.equal((await send('verify',pc,{...confirm,id:'fog',grade:0})).status,409);
await call('verify',pc,{...confirm,id:'fog',grade:null});
assert((await call('sync',mobile,{...data,row:fog})).reviewed_at);
assert.equal((await call('list',pc)).rows.length,0);
const summary=await call('pair-count',pc);
assert(summary.reviews.some(r=>r.id==='fog'&&r.grade===null));
assert(summary.reviews.every(r=>!('thumbnail' in r)&&!('payload' in r)&&!('note' in r)));
const archived=(await call('list',mobile,{reviewed:true})).rows.find(x=>x.id==='fog');
assert.equal(archived.final_grade,null);
assert.equal(archived.thumbnail,null);
assert.equal((await reviewedInputs(db,[])).length,1);
{
 const {encodeSnapshot}=await import('./compression.mjs');
 const c=await encodeSnapshot(JSON.stringify({policy:'H09-B13-v1',report:{usable:1,formalTrainingEligible:false,operationalPromotion:false},samples:[{date:'2026-12-19',period:'sunrise',features:['PRIVATE']}],model:'PRIVATE'}));
 sql.exec('CREATE TABLE v50_satellite_replay_experiments(created_at,data,original_bytes,compressed_bytes,sha256)');
 sql.prepare('INSERT INTO v50_satellite_replay_experiments VALUES(?,?,?,?,?)').run(1,c.data,c.originalBytes,c.compressedBytes,c.sha256);
 const counts=await call('pair-count',mobile);
 assert.deepEqual(counts.satelliteReplay.dates,[{day:'2026-12-19',sunrise:1,sunset:0}]);
 assert(!JSON.stringify(counts).includes('PRIVATE'));
 sql.exec("UPDATE v50_satellite_replay_experiments SET sha256='corrupt'");
 assert.equal((await call('pair-count',pc)).satelliteReplay,null);
}
// Formal catch-up is distinct from the research API and stored-only summary.
{
 const {encodeSnapshot}=await import('./compression.mjs');
 const {fields}=await import('../weather/preview_model.mjs');
 const original=Date.now;
 const clock=Date.parse('2026-12-23T09:00:00+08:00');
 Date.now=()=>clock;
 try{
  // Extend pre-existing test sessions against the fixed test clock.
  sql.exec('UPDATE v50_review_sessions SET expires='+ (clock+1800000));
  const rows=[
   {...row,id:'dec22',observed_at:'2026-12-22T17:00+08:00',period:'sunset',latitude:24.43,longitude:118.32},
   {...row,id:'dec23',observed_at:'2026-12-23T06:30+08:00',period:'sunrise',latitude:26.16,longitude:119.95},
   {...row,id:'noarchive',observed_at:'2026-12-22T06:00+08:00',period:'sunrise'}
  ];
  for(const o of rows){
   await call('sync',mobile,{row:o,thumbnail:null});
   await call('verify',pc,{id:o.id,grade:o.grade,removePhoto:true});
  }
  for(const o of rows.slice(0,2)){
   const at=Date.parse(o.observed_at)-2*3600000;
   const valid=Date.parse(o.observed_at);
   const time=[new Date(Math.floor(valid/3600000)*3600000+28800000).toISOString().slice(0,16),new Date(Math.floor(valid/3600000)*3600000+32400000).toISOString().slice(0,16)];
   const m={latitude:o.latitude,longitude:o.longitude,utc_offset_seconds:28800,v50FetchedAt:at,hourly:{time,...Object.fromEntries(fields.map(k=>[k,[10,10]]))}};
   const snapshot={fetchedAt:at,records:[{lat:o.latitude,lon:o.longitude,models:{ecmwf_ifs:m,gfs_seamless:m}}]};
   const c=await encodeSnapshot(JSON.stringify(snapshot));
   sql.prepare('INSERT INTO v50_forecast_evidence(fetched_at,available_at,data,original_bytes,compressed_bytes,sha256) VALUES(?,?,?,?,?,?)').run(at,at,c.data,c.originalBytes,c.compressedBytes,c.sha256);
  }
  sql.exec("INSERT INTO v50_weather VALUES('current','{}',0)");
  // Fake database size for capacity guard, leave all SQL statements real.
  const prep=db.prepare;
  db.prepare=q=>{const out=prep(q);const all=out.all;out.all=function(){const res=all.call(this);return {...res,meta:{size_after:10000}}};return out};
  globalThis.fetch=()=>{throw Error('Formal pairing must not contact providers')};
  try{
   const before=await call('pair-count',mobile);
   assert.equal(before.count,0);
   const after=await call('pair-formal',mobile);
   assert.equal(after.count,2);
   assert.deepEqual(after.formalDates,[{day:'2026-12-23',sunrise:1,sunset:0},{day:'2026-12-22',sunrise:0,sunset:1}]);
   assert(after.pendingDates.some(d=>d.day==='2026-12-22'&&d.noArchive===1));
   assert.equal((await call('pair-formal',mobile)).count,2);
   assert.equal((await call('pair-count',pc)).count,2);
   assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM v50_reviewed_features').get().n,2);
   const catchup=await catchUpReviewed(db,clock);
   assert.equal(catchup.count,2);assert.equal(catchup.providerCalls,0);
   assert.equal((await catchUpReviewed(db,clock+3600000)).status,'already-checked-or-running');

  }finally{db.prepare=prep;globalThis.fetch=service}
 }finally{Date.now=original;sql.exec('UPDATE v50_review_sessions SET expires='+(Date.now()+1800000));}
}
await call('logout',mobile);
assert.equal((await send('list',mobile)).status,401);
sql.exec('UPDATE v50_review_sessions SET expires=0');
assert.equal((await send('list',pc)).status,401);
console.log('Cross-device review regression passed');

 // Regression: archived weather without trustworthy publication time stays out of formal pairs.
{
 const {historicalWeather}=await import('./review-recovery.mjs');
 const {fields}=await import('../weather/preview_model.mjs');
 const o={lat:23,lon:120,observedAt:Date.parse('2026-12-16T06:00+08:00')};
 const point={latitude:23,longitude:120,utc_offset_seconds:28800,hourly:{time:['2026-12-16T06:00'],...Object.fromEntries(fields.map(k=>[k,[1]]))}};
 const row={ecmwf_ifs:point,gfs_seamless:point};
 assert.equal(historicalWeather(o,[row]).formalTrainingEligible,false);
 assert.equal(historicalWeather(o,[{ecmwf_ifs:point}]),null);
 assert.equal(historicalWeather({...o,lat:24},[row]),null);
 assert.equal(historicalWeather({...o,lat:23.2},[row,row]),null);
}
